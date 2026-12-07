# The Codeitoris GitHub App

Upstream signs people in to GitHub through T3's own app, "T3 Code for GitHub". Codeitoris uses
an app of its own. One app serves two jobs:

- **Now, in the desktop app.** Settings → Source control & issues shows the app with a "Sign in
  with GitHub" button. It uses GitHub's device flow: the app shows a code, the person enters it on
  github.com, and the server gets a user token that lifts GitHub's per-user rate limit on repos
  where the app is installed.
- **Later, in the backend (plan section 7.6).** Webhooks for pull requests, reviews and checks,
  merging with the app's token, and reviews posted as the member who wrote them.

The fork needs only the first job. The table below marks which permissions are for the backend,
so you can grant them now and avoid asking every organisation to approve new permissions later.

## Create the app

Create it under the Conditoris organisation: **Settings → Developer settings → GitHub Apps → New
GitHub App** (`https://github.com/organizations/Conditoris/settings/apps/new`).

| Field                                                  | Enter                                                                                    |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| GitHub App name                                        | `Codeitoris`. If GitHub says it is taken, pick another name and see "After creating it". |
| Description                                            | `Codeitoris, a desktop app for coding agents built for the Conditoris team.`             |
| Homepage URL                                           | `https://github.com/Conditoris/codeitoris`                                               |
| Callback URL                                           | Leave empty. The device flow needs none. The backend adds one in phase 7.6.              |
| Expire user authorization tokens                       | Checked. The server refreshes tokens on its own.                                         |
| Request user authorization (OAuth) during installation | Unchecked.                                                                               |
| Enable Device Flow                                     | **Checked.** Sign-in does not work without it.                                           |
| Setup URL                                              | Leave empty.                                                                             |
| Redirect on update                                     | Unchecked.                                                                               |
| Webhook → Active                                       | **Unchecked** for now. There is no backend to receive events yet.                        |
| Webhook URL and secret                                 | Leave empty for now.                                                                     |
| Where can this GitHub App be installed?                | **Any account**, so each network organisation and personal account can install it.       |

### Permissions

Set these under "Permissions". Anything not listed stays at "No access".

| Permission                   | Access         | Needed by                                                                                                                                                       |
| ---------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repository → Metadata        | Read-only      | Both. GitHub sets it and it can't be removed.                                                                                                                   |
| Repository → Pull requests   | Read and write | Both. Listing, opening, editing, reviewing and merging pull requests.                                                                                           |
| Repository → Contents        | Read and write | Both. Stack rebases push branches, deleting and reverting branches, and merging. The backend's `push` events need at least read.                                |
| Repository → Issues          | Read and write | Fork. Issue view, comments, labels and status.                                                                                                                  |
| Repository → Checks          | Read and write | Both. Check runs and their annotations. The backend's `check_suite` and `check_run` events need at least read.                                                  |
| Repository → Actions         | Read and write | Both. Workflow runs and job logs, re-running jobs, approving runs from outside contributors. The backend's `workflow_run` events need at least read.            |
| Repository → Commit statuses | Read-only      | Fork. Status checks on a pull request.                                                                                                                          |
| Repository → Workflows       | Read and write | Both. GitHub refuses a push or merge that changes a file in `.github/workflows` without it, and the network repos have workflow files.                          |
| Repository → Packages        | Read-only      | Backend only. The `package` events in 7.6.                                                                                                                      |
| Repository → Administration  | Read and write | Fork, optional. Only for creating a new repository from Codeitoris. I didn't confirm whether upstream falls back to your own GitHub login when this is missing. |
| Organization → Members       | Read-only      | Fork. Offering teams as reviewers.                                                                                                                              |
| Account → Starring           | Read and write | Fork, optional. The "star this repository" action.                                                                                                              |

### Events

Leave every event unchecked while the webhook is off. When the backend is ready, turn the webhook
on and subscribe to: Pull request, Pull request review, Pull request review comment, Pull request
review thread, Check suite, Check run, Workflow run, Push and Package. GitHub only lists an event
once its permission above is granted.

Then click **Create GitHub App**.

## After creating it

1. Under "Display information", upload `conditoris/brand/icons/codeitoris-web-icon-512x512.png`
   as the logo. The sign-in screen in Codeitoris shows the same icon.
2. Copy three values from the app's page into
   `packages/shared/src/conditoris/githubApp.ts`:

   | Value on GitHub              | Where it is                                                        | Field in `CODEITORIS_GITHUB_APP` |
   | ---------------------------- | ------------------------------------------------------------------ | -------------------------------- |
   | Client ID (starts with `Iv`) | "About" on the app's General page                                  | `clientId`                       |
   | The app's name               | The name you entered                                               | `name`                           |
   | The slug                     | The last part of the public link, `https://github.com/apps/<slug>` | `slug`                           |

   The client ID is public, so it can sit in this repository. With it filled in, every server
   built from the fork turns the app sign-in on. A `github_app_client_id` in a machine's
   `T3CODE_FEATURE_FLAGS` still wins over it.

3. Install the app on the Conditoris organisation and each network organisation, from the app's
   public page. Choose "All repositories" or the repos you work in. Codeitoris uses the app's
   token only on repos an installation covers, and your own GitHub login elsewhere.
4. Don't generate a client secret or a private key for the fork. It needs neither. The backend
   needs both, and a webhook secret, when 7.6 is built. Those go in the backend's secret store,
   never in this repository.
