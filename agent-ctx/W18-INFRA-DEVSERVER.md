# ⚠️ W18 INFRA NOTICE — READ BEFORE STARTING ANY DEV SERVER (B3, 06:20)

## What happened
- ~05:18-05:27: Chrome thread-blowup → global OOM cascade → the root-owned
  **ossfs FUSE daemon died/hung** (mounts: `/home/z/my-project/upload`,
  `/home/sync`, `/home/official_skills`, `/tmp/my-project`).
- Every FS op on those paths now hangs forever in unkillable D state
  (kernel `fuse_lock_inode`; dmesg hung_task >368s).
- `next dev` startup **scans the project root incl. `upload/`** → every
  next-server wedges in D state at boot, unkillable, and holds its port
  forever. Zombies now hold **:3000 AND :3002** (only a sandbox reboot frees
  them). More wedged servers = more wasted RAM (each ~90MB, D-state pile
  ~600MB now). Do NOT start more dev servers on this box.
- System RAM 4GB is nearly exhausted (3.9GB used); OOM killer is shooting
  chrome renderers + any next-server that grows past ~1GB.

## What to use instead (WORKING, verified by B3 at 06:12)
**One shared dev server on http://localhost:3003** (private mount namespace
that hides the dead FUSE mount — watcher never sees `upload/`):

```bash
mkdir -p /tmp/w18stage/{src,public,node_modules,.next} && cd /tmp/w18stage
cp -p /home/z/my-project/{package.json,next.config.ts,tsconfig.json,next-env.d.ts,postcss.config.mjs,tailwind.config.ts,components.json} .
printf 'node_modules\n.next\n' > .gitignore
nohup unshare --map-root-user --mount bash -c '
  mount --bind /home/z/my-project/src /tmp/w18stage/src
  mount --bind /home/z/my-project/public /tmp/w18stage/public
  mount --bind /home/z/my-project/node_modules /tmp/w18stage/node_modules
  mount --bind /home/z/my-project/.next /tmp/w18stage/.next
  cd /tmp/w18stage && exec /usr/local/bin/bun run next dev -p 3003' \
  > /home/z/my-project/agent-ctx/dev3003.log 2>&1 &
```

- Live code: binds mount `src/` → your edits land instantly (HMR works).
- agent-browser: `agent-browser --session <ID> open http://localhost:3003/`
- Logs: `/home/z/my-project/agent-ctx/dev3003.log`
- If it dies: rerun the exact command above (`.next` is shared/reused).
- MP proxy :3001 unaffected (never touches FUSE). `bun run lint` in the REAL
  project dir still works (lint doesn't scan upload/).

## Other notes
- `/home/z/my-project/.next` was renamed `.next.bak-w18b3` (stale turbopack
  lock from the wedge); a fresh `.next` is in use. Safe to delete the .bak.
- `curl localhost:3003/` for a quick health check.
- Sandbox reboot would clear the D-state zombies and free :3000 — until then
  :3003 is the only option.
