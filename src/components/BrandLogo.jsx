import logo from "../assets/Variety-H2O-+-Ice-Cream-Logo-Final.png";
import logo240 from "../assets/logo-240.webp";
import logo480 from "../assets/logo-480.webp";

// How wide each placement draws the logo, in CSS pixels (src/index.css): the sign-in screens up
// to 240px; the app bars by height (36px and 44px tall, so about 83px and 101px wide).
const SHOWN_WIDTH = { "vh2o-auth-logo": "240px", "vh2o-topbar-logo": "104px", "vh2o-appbar-logo": "84px" };

// The shop's logo: the one brand mark on every screen (ROADMAP item I). Browsers pick the smallest
// WebP copy that's sharp at the shown size and screen density (13 kB or 27 kB instead of the 38 kB
// 1080px original, which stays as the fallback). width/height keep the original's proportions,
// so the browser reserves the space before it loads; the class sets the shown size.
export default function BrandLogo({ id, className }) {
  return (
    <picture style={{ display: "contents" }}>
      <source type="image/webp" srcSet={`${logo240} 240w, ${logo480} 480w`} sizes={SHOWN_WIDTH[className] || "240px"} />
      <img id={id} className={className} src={logo} alt="Variety H2O + Ice Cream" width={1080} height={470} />
    </picture>
  );
}
