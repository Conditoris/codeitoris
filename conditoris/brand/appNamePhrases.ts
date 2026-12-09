const APP_NAME = "Codeitoris";

// "T3" as a word of its own, and not one of T3's services or T3 Tools, the company named in the
// desktop app's liability notice. Those keep their names.
const T3 = String.raw`(?<![\p{L}\p{N}_])T3(?![\p{L}\p{N}_])(?![ -](?:Chat|Connect|Code)\b)(?! Tools\b)`;

const after = (words: string) => new RegExp(`${T3}(?=${words})`, "gu");
const before = (words: string) => new RegExp(`(?<=${words})${T3}`, "gu");

interface LocalePhrases {
  /** Where "T3" names the app. Each regex matches only the "T3" it renames. */
  readonly rename: ReadonlyArray<RegExp>;
  /** Where "T3" names T3 the company, which the agent feedback setting reports to. */
  readonly keep: ReadonlyArray<RegExp>;
}

/**
 * The phrases in which upstream calls the app "T3", for every language it ships. Each language's
 * catalogue must be fully covered by `rename` and `keep`; `appNamePhrases.test.ts` fails on an
 * upstream string that uses a new phrase.
 */
export const APP_NAME_PHRASES: Readonly<Record<string, LocalePhrases>> = {
  en: {
    rename: [
      // client-runtime matches "the T3 server WebSocket" in error text this repo does not produce, so
      // only upstream wording can reach it.
      after(
        String.raw`(?: (?:threads?|[Ss]erver(?! WebSocket)|home|desktop|process|system|tools?|operations|requests|MCP|environment|backend|could)\b|'s )`,
      ),
      before(String.raw`\b(?:Start|Restart) `),
    ],
    keep: [after(" team")],
  },
  de: {
    rename: [
      after(String.raw`-(?:Threads?|Servers?|Home|Prozess|Tool|Vorgänge)`),
      after(" (?:Desktop|fordert)"),
      before(String.raw`\bvon `),
    ],
    keep: [after("-Team")],
  },
  es: {
    rename: [
      before(
        String.raw`\b(?:hilos?|servidor|directorio|inicio|sistema|Proceso|herramienta|conocidas)(?: de)? `,
      ),
      before(String.raw`\bUsa `),
      after(" solicita"),
    ],
    keep: [before(String.raw`\bequipo de `)],
  },
  fr: {
    rename: [
      before(
        String.raw`(?:\b[Ff]ils?|\bserveur|\bdossier|\bProcessus|\brépertoire|\boutil|\bopérations|\bhome|\bUtilisez|\bsystème de) `,
      ),
      after(String.raw` (?:home|demande)\b`),
    ],
    keep: [before("équipe ")],
  },
  ja: {
    rename: [
      after(
        " (?:スレッド|ホーム|サーバー|プロセス|ツール|デスクトップ|Server|のシステム|のスレッド|の操作|はデータ)",
      ),
    ],
    keep: [after(" チーム")],
  },
  ko: {
    rename: [after(" (?:스레드|홈|서버|시스템|프로세스|데스크톱|도구|작업|Server)"), after("는")],
    keep: [after(" 팀")],
  },
  pl: {
    rename: [
      before(
        String.raw`(?:wątek|wątku|wątków|wątki|domowy|domowego|domowym|Proces|[Ss]erwer|serwera|systemu|operacje|narzędzie|potomnym|Użyj) `,
      ),
      after(" żąda"),
    ],
    keep: [before("(?:zespołowi|zespołu) ")],
  },
  "pt-BR": {
    rename: [
      before(String.raw`(?:\bthreads?|\bferramenta|\bconhecidas|\bProcesso|\bfilho) do `),
      before(String.raw`\b(?:servidor|pasta|sistema) `),
      after(String.raw` (?:home|Server|solicita|para desktop|deste)\b`),
    ],
    keep: [before(String.raw`\bequipe do `)],
  },
  ru: {
    rename: [
      before(
        "(?:[Тт]ред|треда|тредов|[Тт]реды|каталогом|каталог|системы|сервера|[Сс]ервер|папку|папки|папке|операции|инструмента|десктопный|Процесс|для) ",
      ),
      after(" запрашивает"),
    ],
    keep: [before("(?:команде|команды) ")],
  },
  sv: {
    rename: [
      after("-(?:tråd|hemkatalog|hemmapp|åtgärder|verktyg|skrivbord|server|process)"),
      after(":s "),
      after(" begär"),
    ],
    keep: [after("-teamet")],
  },
  zh: {
    rename: [after(" (?:会话|主目录|服务器|系统|进程|桌面版|工具|操作|会请求)")],
    keep: [after(" 团队")],
  },
};

const RENAME = Object.values(APP_NAME_PHRASES).flatMap((phrases) => phrases.rename);

/** Renames "T3" wherever a phrase in any language uses it for the app. */
export function renameAppPhrases(code: string): string {
  return RENAME.reduce((renamed, phrase) => renamed.replace(phrase, APP_NAME), code);
}
