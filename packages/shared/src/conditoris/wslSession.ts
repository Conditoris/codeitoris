/**
 * In WSL, names the Windows server's state folder as a Linux path. The desktop writes it before
 * each WSL launch, and the WSL server keeps its Codeitoris session there, so both sides share one
 * sign-in. Missing when the distro can't see Windows drives.
 */
export const WSL_SESSION_POINTER_PATH = "/etc/t3code/codeitoris-session";
