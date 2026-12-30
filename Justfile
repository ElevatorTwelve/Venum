# Venum task runner. Run `just` to list the recipes.

opener := if os() == "macos" { "open" } else if os() == "windows" { "start" } else { "xdg-open" }

default:
    @just --list

# Install the exact locked packages and the browser used by the checks.
install:
    npm ci
    npx playwright install chromium

# Verify the installed packages against the lockfile and the registry signatures (needs a network),
# then build, test, and start a race in a browser.
check:
    npm ls --all > /dev/null
    npm audit signatures
    npm run build
    npm test
    node tools/doctor.mjs

# Build the game and open it in the default browser.
run:
    npm run build
    {{opener}} dist/index.html
