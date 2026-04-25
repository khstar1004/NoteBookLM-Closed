# Repository Guidelines

## Project Structure & Module Organization
- `main.go` is the entry point for the CLI/server bootstrap.
- `backend/` contains the application logic: HTTP server, auth, storage, vector handling, model integrations, and shared types.
- `backend/frontend/` holds the embedded web UI (`index.html`, `static/app.js`, `static/style.css`, `favicon.svg`).
- `docs/` stores reference material and screenshots; keep generated assets out of source control.
- Runtime data is created under `data/`, `logs/`, and `uploads/`; these paths are ignored by Git.

## Build, Test, and Development Commands
- `make build` builds the binary as `./notex`.
- `make run` starts the server in development mode.
- `make dev` creates `data/uploads` and then runs the server.
- `make test` runs `go test -v ./...` across the module.
- `make test-coverage` generates `coverage.out` and `coverage.html`.
- `make fmt`, `make vet`, and `make lint` run formatting, Go vet, and `golangci-lint` respectively.
- `make check` runs the local quality gate: format check, vet, and lint.

## Coding Style & Naming Conventions
- Use standard Go formatting only; `gofmt` controls indentation and alignment.
- Keep package names short and lowercase; exported identifiers use `CamelCase`.
- Prefer descriptive JSON field names in `snake_case`, matching the existing structs in `backend/types.go`.
- Keep comments brief and practical. Add them only where the code path is not obvious.

## Testing Guidelines
- The repository currently relies on `go test ./...` and CI runs the same command on every push and pull request.
- Place new tests beside the code they cover in `*_test.go` files.
- Use table-driven tests for handlers, config parsing, storage, and transformation logic when possible.
- If you add new behavior, include a regression test or explain why it is hard to test locally.

## Commit & Pull Request Guidelines
- Commit messages in history are short, imperative, and often prefixed with an issue number, for example `#19 support audio`.
- Keep commits focused on one change set and avoid mixing refactors with feature work.
- Pull requests should summarize the change, note any config or migration impact, and mention verification steps.
- Include screenshots or short screen recordings for UI changes under `backend/frontend/`.

## Security & Configuration Tips
- Copy `.env.example` to `.env` for local setup; do not commit secrets or API keys.
- Review changes to `backend/config.go` and `.env.example` together when adding new settings.
- Treat generated logs, uploads, and local databases as disposable runtime artifacts.
- This program should be executed in ad offline military network environment.
