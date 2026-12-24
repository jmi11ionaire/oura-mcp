# Changing oura-mcp's checks yourself

Three files tell every agent how to check oura-mcp work. They live in this repo, so you change them like any other code, and the change reaches every agent once it's merged.

| File | What it does | Who reads it |
| --- | --- | --- |
| `scripts/check.sh` | Builds (the TypeScript typecheck), runs the unit tests, then runs `scripts/smoke.mjs`, which starts the server as your app and as Amanda's and checks what each exposes. `--fast` skips the smoke test. | You. Claude Code's Stop hook on your Macs, before a session finishes with changes; that run is always fast. `--full` forces the smoke test. Cloud and Codex agents, because your global rules tell them to run it. |
| `.claude/skills/verify/SKILL.md` | Steps for checking a change on a local server with made-up credentials, for both deployments. | Claude Code, in any session in this repo on a Mac or in the cloud. It loads the skill when a change needs checking, or when you type `/verify`. |
| `docs/SECURITY.md` | The threat model: what the server holds, who can reach it, what matters, what you accept. | Agents changing auth, secrets, tools or the Fly configs, because `AGENTS.md` points them to it. Review threads, when you ask for a security review. |

## How a change reaches the agents

1. Edit the file on a branch.
2. Run `scripts/check.sh` to make sure you didn't break the checks themselves.
3. Ship it through the batch PR like any other change.
4. After you merge, every new worktree and cloud session starts from `master` and has it. Your own checkout gets it on `git pull`. Nothing in dotfiles needs to change, and none of these files are deployed, so neither Fly app needs a deploy.

To undo a change, revert its commit: `git revert <commit>` on a batch branch, then merge as usual.

## Worked example: make check.sh catch a committed .env

This repo is public, so a tracked `.env` would publish your Oura token. This adds a step that fails when `.env` is tracked by Git. It takes about five minutes, and it runs in a throwaway worktree so your checkout isn't touched.

1. Make a worktree from the latest `master`:

   ```bash
   cd ~/develop/personal/oura-mcp && git fetch origin && git worktree add -b try/check-guard ../oura-mcp-try origin/master && cd ../oura-mcp-try
   ```

2. Open `scripts/check.sh` and find the line `step "Build (TypeScript typecheck and compile)"`. Paste this just above it:

   ```bash
   step "No secrets tracked"
   tracked=$(git ls-files .env)
   if [[ -n "$tracked" ]]; then
     echo "These files hold secrets and must not be in Git:" >&2
     echo "$tracked" >&2
     exit 1
   fi
   summary+=("no secrets tracked")

   ```

3. Run the checks. The first run also installs dependencies, because the new worktree has none:

   ```bash
   scripts/check.sh
   ```

   The last line should be `check.sh: no secrets tracked; build passed; unit tests passed; smoke test passed`.

4. Prove it catches the problem. This force-adds a fake `.env`, runs the check, and cleans up:

   ```bash
   echo FAKE=1 > .env && git add -f .env && scripts/check.sh --fast; git rm -q --cached .env && rm .env
   ```

   You should see `These files hold secrets and must not be in Git:` and `.env`, and the check stops before the build.

5. Keep it or throw it away.
   - To keep it, commit and push the branch, then ask the coordinator to fold `try/check-guard` into the next batch.
   - To throw it away, remove the worktree and branch:

     ```bash
     cd ~/develop/personal/oura-mcp && git worktree remove --force ../oura-mcp-try && git branch -D try/check-guard
     ```

## Changing the other two

The same flow works for both: branch, edit, check, batch PR.

- **The verify skill.** Edit the numbered steps in plain English. Keep step 4, "Steps only Jesse can do", current, because agents use it to decide what to report as not tested. To check your edit, start a new Claude Code session in the worktree and type `/verify`. It should follow your new steps.
- **The smoke test.** When the two deployments should differ in a new way, add the setting to the `deployments` list in `scripts/smoke.mjs` and a check for it, so both apps keep getting tested.
- **The threat model.** When an answer changes, such as moving off personal access tokens or adding an inbox token, update the matching table row and "Accepted risks". Move a settled question out of "Open questions". To check it, ask a fresh session to review a recent change against `docs/SECURITY.md` and see whether it uses your new wording.
