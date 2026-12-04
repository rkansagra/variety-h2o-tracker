import { useEffect } from "react";
import { recapSummary } from "../lib/recap";
import { CARD_HEIGHT, CARD_WIDTH, drawRecapCard, loadLogo } from "../lib/recapImage";

// The preview: the card itself, scaled to the screen. `canvasRef` lets the screen turn the same
// canvas into the shared image.
export default function RecapCard({ id, text, canvasRef }) {
  useEffect(() => {
    const ctx = canvasRef.current?.getContext?.("2d");
    if (!ctx) return undefined;
    let cancelled = false;
    drawRecapCard(ctx, text, null);
    loadLogo().then((image) => {
      if (!cancelled && image) drawRecapCard(ctx, text, image);
    });
    return () => {
      cancelled = true;
    };
  }, [text, canvasRef]);

  return (
    <canvas
      id={id}
      ref={canvasRef}
      width={CARD_WIDTH}
      height={CARD_HEIGHT}
      role="img"
      aria-label={recapSummary(text)}
      style={{
        display: "block", width: "100%", maxWidth: 360, height: "auto", aspectRatio: `${CARD_WIDTH} / ${CARD_HEIGHT}`,
        borderRadius: "var(--vh2o-radius-card)", boxShadow: "var(--vh2o-shadow-raised)",
      }}
    />
  );
}

