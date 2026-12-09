# Code intelligence

The IDE page's file viewer can go to a declaration, show what a name is, and list where it is
used. The same works on the new side of a diff: the **Changes** button on a modified file shows it
against the last commit, and every key below still works on the changed lines.

| Keys                  | What it does                                             |
| --------------------- | -------------------------------------------------------- |
| Ctrl+B, or Ctrl+click | Go to declaration                                        |
| Ctrl+Q (F1 on macOS)  | Quick documentation at the cursor. Hovering shows it too |
| Alt+F7                | Find usages                                              |

On macOS, Cmd stands in for Ctrl. Ctrl+B is the plan's key for go to declaration, and upstream
binds it to the sidebar toggle. Inside the code view, go to declaration gets it; everywhere else
it still toggles the sidebar. `conditoris/SEAMS.md` lists the one-line change that allows this.

## Two tiers

**Tier 1, by name.** The environment server runs `git grep` for the word, parses only the files
that hold it with tree-sitter, and keeps each parsed file's declarations until the file changes,
for the 5,000 files used most recently. A search's hits are reused for 30 seconds while HEAD stays
put. Files are parsed one at a time, yielding to the event loop between them.
It needs no build and no index of the whole worktree, which is why it answers in a fresh worktree
straight away. It does not resolve imports, so every answer is marked **Approximate**, with the
reason in the marker's tooltip. Several declarations with the same name come back as a list.

Measured on a fresh clone of CrystalCore with no build (1,441 Kotlin files, 5.7 MB): the first
go-to-definition on a class name took 177 ms, including loading the parser; later ones took 110 to
225 ms. Parsing every file up front would have taken 14 s, so the index parses on demand.

The Kotlin and Java grammars come from each grammar's GitHub release, pinned by SHA-256 in
`apps/server/src/conditoris/codeIntel/grammars.ts`, and are saved in the server's state folder on
first use. The same files ship in the grammars' npm packages, but those packages also carry native
builds for six platforms and runtime dependencies the server has no use for.

**Tier 2, a language server.** The environment server starts JetBrains' Kotlin language server
for the repository the file is in, the first time someone asks in it, and talks LSP to it over
stdio. The page reaches it through `POST /api/conditoris/code-intel/definition`, `/hover` and
`/references`, under the environment session like every other Conditoris route. The plan named a
WebSocket for this. Plain requests turned out simpler: the page only ever asks one question and
waits for one answer, and the server already holds the open documents. While a server is starting
or loading the project, and whenever it finds nothing, the page gets the tier 1 answer, marked
approximate, with the reason.

Every file is checked by its real path, links resolved, before Codeitoris reads it or hands it to
the language server. A file that resolves outside the session's folder is refused. So is any
place the language server names outside that folder: it is dropped unread. A place inside a
library jar shows only the file's name.

A repository whose Gradle import fails gets tier 1 only, and the page says why. Codeitoris does
not start that server again for 10 minutes, or until someone presses **Try again** on the
Codeitoris page.

## The limit

Each person sets it on the Codeitoris page, under **Code intelligence**:

- **Language servers at once**: 0 to 4, default 2. While the limit is in use, a repository
  without a server gets tier 1 answers, and the reason names the servers in the way. A new server
  starts once one of them has sat unused for the idle time, or someone stops it on this page. So
  two repositories asked in turn never restart a server on every request. Lowering the limit
  stops the servers used longest ago at once. Zero leaves tier 1 only.
- **Stop an unused server after**: default 10 minutes.

The same section lists the servers running now with their state and memory, and stops one on
request. Memory there counts the server and every process it started. The setting lives in
`codeitoris-code-intel.json` in the server's state folder.

When the environment server shuts down, it stops every language server it started, killing the
whole process tree of one that does not exit within 5 seconds. Each running server also has a
file in `~/.codeitoris/language-servers/running/`. If the environment server crashes, the next
one to start stops the servers left behind. It only does that when the server that started them
is gone and the process still has the command line it was given, so a reused process id is safe.

## Which language server

JetBrains' [kotlin-lsp](https://github.com/Kotlin/kotlin-lsp), version 271.3588.0. It is
JetBrains' own Kotlin analysis, it imports Gradle builds the way IntelliJ does, it also answers
for the Java files in a Kotlin project, and it is Apache 2.0. Its README links the downloads from
each GitHub release, with a SHA-256 file beside each.

The community [kotlin-language-server](https://github.com/fwcd/kotlin-language-server) was the
other candidate. Its README now calls the project deprecated in favour of JetBrains' server, and its last
release (1.3.13) is from January 2025. `jdtls` was not needed, since kotlin-lsp resolves the Java files too.

## Installing the language server

Codeitoris does not download it. It looks in `~/.codeitoris/language-servers/kotlin-lsp/271.3588.0/`
and, without it, answers by name only and says so on the Codeitoris page.

1. Download the standalone archive for your platform from the links in the
   [271.3588.0 release](https://github.com/Kotlin/kotlin-lsp/releases/tag/kotlin-lsp%2Fv271.3588.0).
2. Check its SHA-256 against this table, which matches the `.sha256` file published beside each
   download:

   | Platform      | File                                       | SHA-256                                                            |
   | ------------- | ------------------------------------------ | ------------------------------------------------------------------ |
   | Windows x64   | `kotlin-server-271.3588.0.win.zip`         | `ef08ed2c0453e34a99214e6f1185de300c83a11971ad232762cad745f37f46ec` |
   | Windows arm64 | `kotlin-server-271.3588.0-aarch64.win.zip` | `854479efc0dca4b79812f44259fce14933346f990cb1187e8edc3ed914590fdd` |
   | Linux x64     | `kotlin-server-271.3588.0.tar.gz`          | `0232cf959ff59e138c7ce2e8665018ca4622cad1088d63aa727e5b4f6ce73717` |
   | Linux arm64   | `kotlin-server-271.3588.0-aarch64.tar.gz`  | `a31835754904fb6286a974bb415edbde971a19fb81646fd431601f57cf33ff52` |
   | macOS x64     | `kotlin-server-271.3588.0.sit`             | `75685e727b7bb0adcc9d17d9a955d108e4bf6e6c19a6ec838d97315da50cb85a` |
   | macOS arm64   | `kotlin-server-271.3588.0-aarch64.sit`     | `db72f02b4a70936133d66ffbe7540bbed1da3740ab4822dc6684edd04e51b296` |

   On Windows: `Get-FileHash .\kotlin-server-271.3588.0.win.zip`. Elsewhere: `shasum -a 256`.

3. Unpack it so that `bin/intellij-server` (`bin\intellij-server.exe` on Windows) sits directly
   inside `~/.codeitoris/language-servers/kotlin-lsp/271.3588.0/`. It unpacks to about 1.2 GB and
   brings its own Java runtime.

A server inside WSL looks in the Linux home folder, so it needs the Linux archive there.

Before each start, Codeitoris checks the SHA-256 of `bin/intellij-server` against the value it
pins for the platform, taken from the archives above. A different file is refused with a message
on the page, and the repository gets tier 1 answers.

The project still has to build: the import runs the repository's Gradle build, which needs the
Maven credentials and JDK it always needs. The server gets only `PATH`, `JAVA_HOME`,
`GRADLE_USER_HOME`, the home and temp folders, and the few Windows variables Java needs, and none
of the environment server's tokens. So Maven credentials have to live in
`~/.gradle/gradle.properties`, not in environment variables.

## Measured

On the Windows machine the spike ran on (32 threads, 48 GB), with one language server at a time.
Memory is the server process's working set. The Gradle import reused a Gradle daemon that was
already running, so the daemon is not counted; a machine without one starts a daemon of its own,
which stays alive for Gradle's own idle time.

| Repository    | Run                    | Time to first exact definition  | Peak memory | Settled memory  |
| ------------- | ---------------------- | ------------------------------- | ----------- | --------------- |
| CrystalCore   | First start, no caches | 160 s (import 93 s, index 67 s) | 3.6 GB      | 1.24 GB         |
| CrystalCore   | Next start             | 34 s                            | 1.8 GB      | 1.09 to 1.37 GB |
| A plugin repo | First start            | 162 s                           | 1.8 GB      | 1.17 GB         |

The server's heap is capped at 2 GB by its own `intellij-server.exe.vmoptions`; the rest of the
peak is code cache and native memory while it indexes. Two servers settle at about 2.4 GB
together; on a laptop that also runs a game client, a limit of 1 is the safer choice. On the plugin repo, a CrystalCore class resolves
into the library's sources jar, which the page shows by its file name.

Once a server was ready, a definition took 30 to 700 ms, a hover 30 to 500 ms, and find usages
40 ms to 6 s, the slow ones being types used in hundreds of places.

## Exit test

Ten hand-picked CrystalCore symbols, asked through the same code the page calls
(`createCodeIntel` in `apps/server/src/conditoris/codeIntel/codeIntel.ts`), with the limit set to
one server. "Diff" is the same symbol asked from a working tree where lines were added above it,
so the file differs from the last commit and every line number moved. Each declaration was checked
by hand against the source.

| Symbol                | Asked at, viewer           | Asked at, diff             | Declaration found                                 | Hover                                                          | Usages       |
| --------------------- | -------------------------- | -------------------------- | ------------------------------------------------- | -------------------------------------------------------------- | ------------ |
| `AnalyticsCounter`    | Analytics.kt:143           | Analytics.kt:144           | AnalyticsCounter.kt:34                            | the class signature                                            | 5            |
| `AnalyticsGauge`      | Analytics.kt:163           | Analytics.kt:164           | AnalyticsGauge.kt:34                              | its KDoc                                                       | 5            |
| `counters`            | Analytics.kt:144           | Analytics.kt:145           | Analytics.kt:60, in the diff :61                  | `private val counters: CopyOnWriteArrayList<AnalyticsCounter>` | 2            |
| `withBridge`          | Analytics.kt:145           | Analytics.kt:146           | Analytics.kt:194, in the diff :195                | `private inline fun withBridge(…)`                             | 3            |
| `ActivityJoinedEvent` | Activities.kt:39           | Activities.kt:41           | ActivityJoinedEvent.kt:39                         | its KDoc                                                       | 1            |
| `ActivityType`        | Activities.kt:36           | Activities.kt:38           | ActivityType.kt:35                                | its KDoc                                                       | 5            |
| `Registry`            | Activities.kt:33           | Activities.kt:35           | Registry.kt:35                                    | its KDoc                                                       | 9            |
| `CrystalPlayer`       | Activities.kt:38           | Activities.kt:40           | CrystalPlayer.kt:107                              | the data class signature                                       | 300, the cap |
| `AnimationTrack`      | TrackPlayer.kt:39          | TrackPlayer.kt:40          | AnimationTrack.kt:32                              | its KDoc                                                       | 37           |
| `FastBoard` (Java)    | ScoreboardSubProcess.kt:53 | ScoreboardSubProcess.kt:54 | FastBoard.java:68, the constructor the line calls | the Java class                                                 | 3            |

All twenty definitions and hovers came back exact, and each usage list held the spot it was asked
from. At most one server was alive throughout: asking in the plugin repo stopped the CrystalCore
server before its own started. The pool's own rules, the limit, the idle stop, a failed import and
teardown, are tested against a fake server in `languageServers.test.ts`.
