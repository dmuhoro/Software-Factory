# Runbook — self-hosted verification runners (Linux + Windows)

This runbook wires **CI verification** onto machines the operator owns. It is separate from
`docs/RUNBOOK_EXECUTOR_HOST.md`: that document provisions the *loop's executor host*; this one
provisions the *GitHub Actions runners* that run credential-free gates. Nothing here grants a
runner a repository secret, a cloud credential, or a write to a target tree.

## 0. Topology (decided before install)

| Machine | Role | Labels | Work it may do |
| --- | --- | --- | --- |
| Linux control plane, systemd, bubblewrap | sandbox-capable verification | `self-hosted`, `linux`, `x64`, `sf-verify` | types, dead code, eval gate, adapter gate, docs/evidence gate, secret scan, release-record check, bwrap preflight |
| Windows 10/11 worker, **16 GB RAM** | browser/UI build only | `self-hosted`, `windows`, `x64`, `sf-ui` | `npm ci`, `npm run lint`, `npm run build` |

The Windows worker does **not** run sandbox, loop, or deploy gates: bubblewrap is a Linux
namespace facility, and pretending otherwise would be a false claim. The Linux runner is the
only machine trusted to run the credential-free gates that touch a real filesystem.

Connectivity is **Tailscale first, LAN second**:

- **Tailscale (default).** Both machines join the same tailnet. The runner's outbound HTTPS to
  GitHub does not need a tailnet, but operator access to each machine (SSH/RDP, health checks)
  does. No public inbound port is opened.
- **LAN (fallback).** If Tailscale is unavailable, both machines use a trusted LAN segment with
  DHCP-reserved addresses. GitHub Actions still uses runner-initiated outbound connections; the
  LAN is only for operator management. Do not port-forward a runner or the loop's loopback-bound
  service to the internet.

## 1. Create the runners in GitHub (operator action)

In the repository: **Settings → Actions → Runners → New self-hosted runner**. Choose Linux for
the control plane and Windows for the worker. GitHub shows a one-time registration command and a
token. The token is operator-owned, single-use, expires quickly, and must never be pasted into a
file in this repository, a commit message, a workflow, or a support ticket.

Run the displayed commands in a shell on the machine. Add the labels when `config.sh` /
`config.cmd` prompts for extra labels, or pass them explicitly:

```bash
# Linux control plane (the token below is a placeholder, never a value from this repo)
./config.sh --url https://github.com/<owner>/<repo> --token <RUNNER_TOKEN> \
  --labels sf-verify --unattended --replace
sudo ./svc.sh install
sudo ./svc.sh start
```

```powershell
# Windows 16 GB worker (PowerShell in the runner directory)
.\config.cmd --url https://github.com/<owner>/<repo> --token <RUNNER_TOKEN> --labels sf-ui --unattended --replace
.\svc.cmd install
.\svc.cmd start
```

Confirm both are online and labelled in **Settings → Actions → Runners** before dispatching.

## 2. Linux control plane prerequisites

```bash
node --version     # 22.x
npm --version
git --version
command -v bwrap && bwrap --version
```

If `bwrap` is missing, install it from the distro package. The workflow runs a real `bwrap
--unshare-*` smoke test and fails closed before any gate when it cannot create a container — no
gate silently runs unsandboxed. If the distro restricts unprivileged user namespaces, fix that on
the host (`kernel.apparmor_restrict_unprivileged_userns=0` on Ubuntu 24.04) or decline to run the
job; do not remove the preflight.

### 2b. Least-privilege runner account (ADR-014 §2)

ADR-014 §2 requires a dedicated unprivileged account for code execution. The loop's executor host
is provisioned by `deploy/host/provision-executor-host.sh`; the GitHub Actions verification runner
is re-homed onto its own unprivileged account with `deploy/host/rehome-actions-runner.sh`. Running
a verification runner as the operator's login account gives a compromised workflow step the
operator's shell environment, so treat that as an open host-hardening item until the check below
passes.

```bash
# Read-only status on the runner host (no root needed; exits 1 until re-homed)
bash deploy/host/rehome-actions-runner.sh --check --runner-dir <actions-runner-dir>

# Operator action, with sudo, on the runner host: creates 'sfci' (system, nologin, no sudo),
# transfers runner directory ownership, and reinstalls the systemd unit as that account
# using the existing registration — no new token, no secret value is read or stored.
sudo bash deploy/host/rehome-actions-runner.sh --runner-dir <actions-runner-dir>
```

The `--check` mode fails closed: a missing account, a privileged group, a root or operator-owned
listener, or a unit without `User=sfci` makes it exit 1. Re-dispatch `self-hosted-verify.yml`
after re-homing to prove the labelled runner still claims and passes the Linux control-plane job.

## 3. Tailscale and LAN (operator action)

```bash
# On each machine
tailscale up
tailscale status          # both nodes present, same tailnet
```

Tailscale ACLs should permit the operator's management host to reach SSH (Linux) and RDP
(Windows) on the tailnet only. The runners reach GitHub over ordinary outbound HTTPS.

LAN fallback: reserve the machines' LAN addresses in DHCP, reach them only from the management
host on that segment, and verify with `ping`/`ssh`/`mstsc`. Never expose a runner service, the
loop's loopback listener, or a port-forward to the public internet.

## 4. Wire and prove the workflow

`.github/workflows/self-hosted-verify.yml` is **manual only** (`workflow_dispatch`). It does not
use `pull_request_target` and contains no `secrets.*` reference, so fork code and repository
credentials never reach a self-hosted runner.

```bash
# Local proof before pushing (actionlint is pinned in the cloud verify workflow)
actionlint -config-file .github/actionlint.yaml .github/workflows/self-hosted-verify.yml
python3 -c "import yaml; yaml.safe_load(open('.github/workflows/self-hosted-verify.yml'))"
npm run verify:self-hosted-workflow
```

Then push the branch and dispatch the workflow from the Actions tab. Both jobs must be claimed by
the labelled runners; a job that stays queued means a label or the runner service is wrong, not
that the gate passed.

## 5. Reading a failure honestly

| Symptom | First check |
| --- | --- |
| Job stays queued | `sudo ./svc.sh status` on the machine; labels exactly `sf-verify` / `sf-ui` |
| Linux job dies at sandbox preflight | `bwrap --version`, then the literal `bwrap --unshare-*` command in the workflow |
| Windows job fails on a bash-only step | it should not have one: only `npm run lint` and `npm run build` run there |
| A secret-looking value appears in a log | treat the credential as burned: rotate it, then inspect the runner's environment |
| Evidence-page or error-contract gate fails | run `npm run render:evidence` / register the new code in `src/utils/apiError.ts`; never loosen the test |

## 6. What this does not do

- No runner holds a model key, tenant credential, Railway token, or AWS credential.
- No live deploy, no loop run, and no second writer of a target tree.
- No claim that the Windows worker can verify sandboxed work.
- No hosted secret injection or external identity provider.
- Host provisioning, Tailscale/LAN administration, and GitHub runner registration stay
  operator-owned work. This repository supplies only the workflow, its config, and this runbook.
