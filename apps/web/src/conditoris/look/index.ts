import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./codeitoris.css";

import { followThemeRing } from "./themeTeal";

const stopFollowingThemeRing = followThemeRing();
import.meta.hot?.dispose(stopFollowingThemeRing);
