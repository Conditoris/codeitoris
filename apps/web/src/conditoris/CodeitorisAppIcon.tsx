// The icon uploaded to the Codeitoris GitHub App, so the sign-in matches what GitHub shows.
import appIconUrl from "../../../../conditoris/brand/icons/codeitoris-web-apple-touch-180.png";

export function CodeitorisAppIcon(props: { readonly className?: string }) {
  return <img src={appIconUrl} alt="" className={props.className} />;
}
