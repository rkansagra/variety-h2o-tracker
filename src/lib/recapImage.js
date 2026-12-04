import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import logo from "../assets/Variety-H2O-+-Ice-Cream-Logo-Final.png";

// The year-end recap card (ROADMAP item Q), drawn on a <canvas> at Instagram Story size so the
// same pixels show in the preview and go into the shared image. No drawing library: the card is
// text, one logo, and two rectangles.
export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1920;
export const RECAP_FILE_NAME = "variety-h2o-recap.png";

const MARGIN = 80;
const INNER = CARD_WIDTH - MARGIN * 2;

// Canvas can't use CSS variables, so read the theme's --vh2o-* tokens when drawing. The card
// follows the device's light or dark theme, like the rest of the app.
function readTokens() {
  const root = getComputedStyle(document.documentElement);
  const token = (name) => root.getPropertyValue(name).trim();
  return {
    background: token("--vh2o-accent"),
    text: token("--vh2o-on-accent"),
    panel: token("--vh2o-bar"),
    font: getComputedStyle(document.body).fontFamily || "system-ui, sans-serif",
  };
}

// The logo, loaded once. Resolves to null if it can't load; the card is drawn without it then.
let logoPromise = null;
export function loadLogo() {
  if (!logoPromise) {
    logoPromise = new Promise((resolve) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => resolve(null);
      image.src = logo;
    });
  }
  return logoPromise;
}

// Splits text into lines no wider than maxWidth at the context's current font.
function wrap(ctx, text, maxWidth) {
  const lines = [];
  let line = "";
  for (const word of String(text).split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  // No lone word on the last line ("Your 2026 at Variety / H2O"): move one word down if it fits.
  const last = lines.length - 1;
  if (last > 0 && !lines[last].includes(" ")) {
    const words = lines[last - 1].split(" ");
    const moved = `${words[words.length - 1]} ${lines[last]}`;
    if (words.length > 1 && ctx.measureText(moved).width <= maxWidth) {
      lines[last - 1] = words.slice(0, -1).join(" ");
      lines[last] = moved;
    }
  }
  return lines;
}

function roundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Draws the whole card. `text` is recapCardText()'s result; `logoImage` may be null.
export function drawRecapCard(ctx, text, logoImage, tokens = readTokens()) {
  const font = (weight, size) => `${weight} ${size}px ${tokens.font}`;
  ctx.clearRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  ctx.fillStyle = tokens.background;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // The logo on the app bar's color, where it's drawn in the app in both themes.
  const panelTop = 96;
  const panelHeight = 400;
  ctx.fillStyle = tokens.panel;
  roundedRect(ctx, MARGIN, panelTop, INNER, panelHeight, 48);
  ctx.fill();
  if (logoImage) {
    const logoWidth = 760;
    const logoHeight = Math.round((logoImage.naturalHeight / logoImage.naturalWidth) * logoWidth) || 331;
    ctx.drawImage(logoImage, (CARD_WIDTH - logoWidth) / 2, panelTop + (panelHeight - logoHeight) / 2, logoWidth, logoHeight);
  }

  ctx.fillStyle = tokens.text;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  let y = panelTop + panelHeight + 130;

  ctx.font = font(800, 76);
  for (const line of wrap(ctx, text.title, INNER)) {
    ctx.fillText(line, MARGIN, y);
    y += 92;
  }
  if (text.range) {
    ctx.globalAlpha = 0.85;
    ctx.font = font(600, 44);
    ctx.fillText(text.range, MARGIN, y);
    ctx.globalAlpha = 1;
  }

  y += 250;
  ctx.font = font(800, 240);
  ctx.fillText(text.headline.value, MARGIN - 8, y);
  y += 80;
  ctx.font = font(700, 56);
  ctx.fillText(text.headline.label, MARGIN, y);

  // The other stats in a two-column grid, each shrunk to fit its column if it has to be.
  const column = (INNER - 40) / 2;
  const fit = (weight, size, value) => {
    let s = size;
    ctx.font = font(weight, s);
    while (s > 24 && ctx.measureText(value).width > column) {
      s -= 4;
      ctx.font = font(weight, s);
    }
  };
  text.rows.forEach((row, i) => {
    const x = MARGIN + (i % 2) * (column + 40);
    const rowY = y + 180 + Math.floor(i / 2) * 200;
    fit(800, 72, row.value);
    ctx.fillText(row.value, x, rowY);
    ctx.globalAlpha = 0.85;
    fit(600, 40, row.label);
    ctx.fillText(row.label, x, rowY + 54);
    ctx.globalAlpha = 1;
  });

  // Footer: the shop's address on the web is the point of sharing.
  ctx.font = font(800, 60);
  ctx.fillText(text.website, MARGIN, CARD_HEIGHT - 190);
  ctx.globalAlpha = 0.85;
  ctx.font = font(600, 40);
  ctx.fillText(text.shopName, MARGIN, CARD_HEIGHT - 132);
  ctx.font = font(500, 28);
  ctx.fillText(text.footnote, MARGIN, CARD_HEIGHT - 80);
  ctx.globalAlpha = 1;
}

// The drawn card as a PNG file, or null if the browser can't make one.
export function cardToFile(canvas) {
  return new Promise((resolve) => {
    if (!canvas?.toBlob) {
      resolve(null);
      return;
    }
    canvas.toBlob((blob) => resolve(blob ? new File([blob], RECAP_FILE_NAME, { type: "image/png" }) : null), "image/png");
  });
}

// Whether the browser's share sheet can take an image file (Android Chrome and iOS Safari can;
// most desktop browsers can't, and get a download instead).
export function canShareImages() {
  if (typeof navigator === "undefined" || !navigator.share || !navigator.canShare) return false;
  try {
    return navigator.canShare({ files: [new File([""], RECAP_FILE_NAME, { type: "image/png" })] });
  } catch {
    return false;
  }
}

// How this device shares the card: "native" in the Android app (whose webview has neither the
// Web Share API nor downloads), "share" in a browser whose share sheet takes image files (phones,
// the iOS home-screen app), and "download" everywhere else.
export function recapShareMode() {
  if (Capacitor.isNativePlatform()) return "native";
  return canShareImages() ? "share" : "download";
}

// Closing the share sheet without picking an app: the browser's AbortError, or the Android
// plugin's "Share canceled".
export function isShareCancel(err) {
  return err?.name === "AbortError" || /cancel/i.test(String(err?.message || ""));
}

// Shares or saves the drawn card the way `mode` says. Resolves false if the image couldn't be
// made; throws if sharing failed (including a cancel, which the caller can ignore).
export async function shareRecapImage(canvas, mode, { title, text }) {
  if (mode === "native") {
    // Android: write the PNG to the app's cache folder (shared through the FileProvider in
    // AndroidManifest.xml, no storage permission needed), then open Android's share sheet on it.
    const dataUrl = canvas?.toDataURL?.("image/png");
    if (!dataUrl?.startsWith("data:image/png")) return false;
    const { uri } = await Filesystem.writeFile({
      path: RECAP_FILE_NAME, data: dataUrl.slice(dataUrl.indexOf(",") + 1), directory: Directory.Cache,
    });
    await Share.share({ title, text, files: [uri], dialogTitle: "Share your recap" });
    return true;
  }
  const file = await cardToFile(canvas);
  if (!file) return false;
  if (mode === "share") await navigator.share({ files: [file], title, text });
  else downloadFile(file);
  return true;
}

// Saves the file through a temporary link, for browsers with no image sharing.
export function downloadFile(file) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
