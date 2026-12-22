{
  description = "freminal.com website dev flake";

  inputs = {
    nixpkgs.url = "github:nixos/nixpkgs/nixos-unstable";

    precommit = {
      url = "github:FredSystems/pre-commit-checks";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    npm-chck.url = "github:FredSystems/npm-chck";
  };

  outputs =
    {
      self,
      nixpkgs,
      precommit,
      npm-chck,
    }:
    let
      inherit (nixpkgs) lib;
      systems = precommit.lib.supportedSystems;
    in
    {
      checks = lib.genAttrs systems (system: {
        pre-commit = precommit.lib.mkCheck {
          inherit system;
          src = ./.;

          # The site's pages link to each other with root-relative routes,
          # which lychee cannot resolve from the markdown sources.
          enableLinkCheck = false;

          # `freminal-data/` is written byte for byte by the data sync from
          # freminal's release bundle. The fixers must never touch it, or the
          # committed data would stop matching the bundle's recorded hash.
          extraExcludes = [
            "^freminal-data/(stable|nightly)/"
            "^freminal-data/[^/]+\\.lock\\.json$"
            # The test fixture is real `cargo xtask site-data` output, kept
            # byte for byte for the same reason, as are the variants built
            # from it (site-data-nightly-only, site-data-v2).
            "^test/fixtures/site-data(-[a-z0-9-]+)?/"
          ];

          check_javascript = true;
          check_docker = true;

          javascript = {
            enableBiome = true;

            # Off on purpose. The shared hook runs `tsc --build`, which cannot
            # parse `.astro` components or resolve the ambient declarations
            # Astro generates into `.astro/types.d.ts`. `npm run check`
            # (`astro check`) is the type gate instead, and it runs in CI.
            enableTsc = false;
            tsConfig = "tsconfig.json";
          };
        };
      });

      devShells = lib.genAttrs systems (
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          chk = self.checks.${system}.pre-commit;

          # Shared by both shells. The `default` shell is what CI enters to
          # lint, so anything added here is paid for on every lint run.
          # Node 26 matches the `node:26-alpine` build stage in the Dockerfile.
          # imagemagick and oxipng run scripts/generate-og-image.sh.
          packages = chk.enabledPackages ++ [
            pkgs.nodejs_26
            npm-chck.packages.${system}.default
            pkgs.imagemagick
            pkgs.oxipng
          ];
        in
        {
          default = pkgs.mkShell {
            inherit packages;
            inherit (chk) shellHook;
          };

          # Opt-in shell for the Playwright end-to-end and accessibility runs:
          #
          #   nix develop .#e2e --command npm run test:e2e
          #
          # Kept out of `default` because the browser bundle is a ~2 GiB
          # closure that the lint job has no use for.
          e2e = pkgs.mkShell {
            inherit packages;

            env = {
              # Playwright's own downloaded browsers do not run on NixOS (they
              # expect an FHS layout), so it uses the nixpkgs bundle instead.
              # `@playwright/test` in package.json must be the same version as
              # nixpkgs' `playwright-driver`, or Playwright reports
              # "Executable doesn't exist". See renovate.json.
              PLAYWRIGHT_BROWSERS_PATH = "${pkgs.playwright-driver.browsers}";
              PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1";
            };

            shellHook = ''
              ${chk.shellHook}
              echo "playwright browsers: $PLAYWRIGHT_BROWSERS_PATH"
            '';
          };
        }
      );
    };
}
