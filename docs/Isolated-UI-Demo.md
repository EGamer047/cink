# Isolated Cink UI demo

Build the React assets with `cd frontend; pnpm run build; cd ..`, then run
`python -m uvicorn scripts.cink_demo:app --host 127.0.0.1 --port 8082`.
Open http://127.0.0.1:8082/ui/dashboard . The demo signs in automatically.

The standalone server uses synthetic in-memory sources, directories, jobs,
run history, file listings and settings. It never imports the production app,
opens its database, or connects to remote servers. Restart the process to
reset changes. It is intended for loopback testing only.

Source, directory and job edits and simulated job runs are supported in memory.
File operations, remote connections, authentication management, backups and
other administrative actions are unavailable. File listings are illustrative.
The demo does not replace the real application on ports 8080 or 8081.
