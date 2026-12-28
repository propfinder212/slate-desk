import type { XRayCardData } from "./xray";

function proxyUrl(url: string): string {
  return `/api/img-proxy?url=${encodeURIComponent(url)}`;
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = proxyUrl(url);
  });
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function formatPrice(price: number | null): string {
  if (price == null) return "Est.";
  return price > 0 ? `+${price}` : String(price);
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width <= maxWidth) {
      line = test;
    } else {
      if (line) lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Renders the approved mobile-first SharpSlips Matchup X-Ray card at 2x resolution
 * (1200px wide) into a PNG Blob using proxied ESPN assets so the canvas is never tainted.
 */
export async function renderXRayToPngBlob(card: XRayCardData): Promise<Blob> {
  const W = 600;
  const SCALE = 2;
  const PAD = 20;
  const INNER = W - PAD * 2;

  const injuredTeams = card.injuries.filter((t) => !t.healthy);
  const estInjHeight =
    injuredTeams.length === 0
      ? 0
      : injuredTeams.reduce((sum, t) => sum + 36 + Math.ceil(t.chips.length / 2) * 32, 16);

  const propsH = 30 + card.props.length * 60;
  const edgesH = card.edges.length > 0 ? 148 : 0;
  const injSectionH = 26 + (injuredTeams.length > 0 ? estInjHeight + 8 : 8);
  const bottomH = 100;
  const footerH = 34;
  const H = 374 + propsH + edgesH + injSectionH + bottomH + footerH;

  const canvas = document.createElement("canvas");
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable.");
  ctx.scale(SCALE, SCALE);

  // Preload images in parallel
  const [offLogo, defLogo, heroImg, ...propImgs] = await Promise.all([
    loadImage(card.offTeam.logo),
    loadImage(card.defTeam.logo),
    loadImage(card.hero.headshot),
    ...card.props.map((p) => loadImage(p.headshot)),
  ]);

  // Background gradients
  const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
  bgGrad.addColorStop(0, "#09111f");
  bgGrad.addColorStop(0.45, "#070c16");
  bgGrad.addColorStop(1, "#060a13");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  const rad1 = ctx.createRadialGradient(W * 0.86, 130, 10, W * 0.86, 130, 320);
  rad1.addColorStop(0, "rgba(16,185,129,0.23)");
  rad1.addColorStop(1, "rgba(16,185,129,0)");
  ctx.fillStyle = rad1;
  ctx.fillRect(0, 0, W, 420);

  const rad2 = ctx.createRadialGradient(30, 30, 10, 30, 30, 260);
  rad2.addColorStop(0, "rgba(6,182,212,0.13)");
  rad2.addColorStop(1, "rgba(6,182,212,0)");
  ctx.fillStyle = rad2;
  ctx.fillRect(0, 0, W, 320);

  const SANS = '"IBM Plex Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const MONO = '"IBM Plex Mono", ui-monospace, SFMono-Regular, monospace';

  let y = 14;

  // 1. Topbar
  const markGrad = ctx.createLinearGradient(PAD, y, PAD + 24, y + 24);
  markGrad.addColorStop(0, "#10b981");
  markGrad.addColorStop(1, "#06b6d4");
  roundRect(ctx, PAD, y, 24, 24, 6);
  ctx.fillStyle = markGrad;
  ctx.fill();

  // Bolt icon
  ctx.fillStyle = "#04131c";
  ctx.beginPath();
  ctx.moveTo(PAD + 14, y + 4);
  ctx.lineTo(PAD + 7, y + 13);
  ctx.lineTo(PAD + 12, y + 13);
  ctx.lineTo(PAD + 10, y + 20);
  ctx.lineTo(PAD + 17, y + 11);
  ctx.lineTo(PAD + 12, y + 11);
  ctx.closePath();
  ctx.fill();

  ctx.font = `700 15px ${SANS}`;
  ctx.fillStyle = "#f8fafc";
  ctx.textBaseline = "middle";
  ctx.fillText("SHARPSLIPS", PAD + 32, y + 12);
  const brandW = ctx.measureText("SHARPSLIPS").width;

  ctx.fillStyle = "#34d399";
  ctx.fillText(" · MATCHUP X-RAY", PAD + 32 + brandW, y + 12);

  ctx.font = `600 12px ${MONO}`;
  ctx.fillStyle = "#cbd5e1";
  ctx.textAlign = "right";
  ctx.fillText(card.tipLabel, W - PAD, y + 12);
  ctx.textAlign = "left";

  y += 33;
  ctx.strokeStyle = "rgba(148,163,184,0.16)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(PAD, y);
  ctx.lineTo(W - PAD, y);
  ctx.stroke();

  // 2. Matchup pill
  y += 12;
  const pillText1 = `${card.offTeam.shortName} Offense`;
  const pillText2 = `${card.defTeam.shortName} Defense`;
  ctx.font = `600 13px ${SANS}`;
  const pw = 22 + ctx.measureText(pillText1).width + 34 + 22 + ctx.measureText(pillText2).width + 24;
  roundRect(ctx, PAD, y, Math.min(pw, INNER), 30, 15);
  ctx.fillStyle = "rgba(15,23,42,0.85)";
  ctx.fill();
  ctx.strokeStyle = "rgba(148,163,184,0.22)";
  ctx.stroke();

  let px = PAD + 10;
  if (offLogo) ctx.drawImage(offLogo, px, y + 6, 18, 18);
  px += 23;
  ctx.fillStyle = "#e2e8f0";
  ctx.fillText(pillText1, px, y + 15);
  px += ctx.measureText(pillText1).width + 10;
  ctx.fillStyle = "#64748b";
  ctx.font = `600 11px ${SANS}`;
  ctx.fillText("VS", px, y + 15);
  px += 24;
  if (defLogo) ctx.drawImage(defLogo, px, y + 6, 18, 18);
  px += 23;
  ctx.font = `600 13px ${SANS}`;
  ctx.fillStyle = "#e2e8f0";
  ctx.fillText(pillText2, px, y + 15);

  // 3. Hero Section (watermark + cutout on right, headline + pills on left)
  const heroTop = y + 36;

  // Watermark logo behind hero portrait
  if (offLogo) {
    ctx.save();
    ctx.globalAlpha = 0.16;
    ctx.drawImage(offLogo, W - PAD - 215, heroTop - 22, 195, 195);
    ctx.restore();
  }

  // Hero portrait with soft bottom fade
  if (heroImg) {
    const imgW = 240;
    const imgH = 175;
    const imgX = W - PAD - imgW + 8;
    const imgY = heroTop - 26;
    ctx.save();
    ctx.drawImage(heroImg, imgX, imgY, imgW, imgH);
    const fade = ctx.createLinearGradient(0, imgY + imgH - 42, 0, imgY + imgH);
    fade.addColorStop(0, "rgba(7,12,22,0)");
    fade.addColorStop(1, "#070c16");
    ctx.fillStyle = fade;
    ctx.fillRect(imgX - 2, imgY + imgH - 42, imgW + 4, 44);
    ctx.restore();
  }

  // Hero Headline
  const longest = Math.max(card.headlineLines[0].length, card.headlineLines[1].length);
  const h1Size = longest <= 12 ? 44 : Math.max(28, Math.floor((44 * 12) / longest));
  ctx.font = `italic 800 ${h1Size}px ${SANS}`;
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "top";
  ctx.fillText(card.headlineLines[0], PAD, heroTop + 6);
  if (card.headlineLines[1]) {
    ctx.fillText(card.headlineLines[1], PAD, heroTop + 6 + h1Size + 2);
  }

  // Hero Badges: "7 OF 10 L10" + "-105 FANATICS"
  const badgeY = heroTop + 108;
  const hitTxt = `${card.hero.l10Hits} OF ${card.hero.l10N}`;
  ctx.font = `700 15px ${MONO}`;
  const hitW = ctx.measureText(hitTxt).width + 44;
  roundRect(ctx, PAD, badgeY, hitW, 30, 8);
  ctx.fillStyle = "#10b981";
  ctx.fill();
  ctx.fillStyle = "#04131c";
  ctx.textBaseline = "middle";
  ctx.fillText(hitTxt, PAD + 10, badgeY + 15);
  ctx.font = `700 11px ${SANS}`;
  ctx.fillText("L10", PAD + 10 + ctx.measureText(hitTxt).width + 12, badgeY + 15);

  const priceTxt = formatPrice(card.hero.price);
  const bookTxt = (card.hero.isEstimated ? "EST." : card.hero.bookTitle).toUpperCase();
  ctx.font = `700 14px ${MONO}`;
  const pw1 = ctx.measureText(priceTxt).width;
  ctx.font = `600 11px ${SANS}`;
  const pw2 = ctx.measureText(bookTxt).width;
  const priceBoxX = PAD + hitW + 10;
  const priceBoxW = pw1 + pw2 + 28;
  roundRect(ctx, priceBoxX, badgeY, priceBoxW, 30, 8);
  ctx.fillStyle = "rgba(15,23,42,0.9)";
  ctx.fill();
  ctx.strokeStyle = "rgba(148,163,184,0.28)";
  ctx.stroke();
  ctx.font = `700 14px ${MONO}`;
  ctx.fillStyle = "#f8fafc";
  ctx.fillText(priceTxt, priceBoxX + 10, badgeY + 15);
  ctx.font = `600 11px ${SANS}`;
  ctx.fillStyle = "#94a3b8";
  ctx.fillText(bookTxt, priceBoxX + 18 + pw1, badgeY + 15);

  // 4. Three Decision KPI Tiles
  y = badgeY + 46;
  const kpiGap = 10;
  const kpiW = (INNER - kpiGap * 2) / 3;
  const kpiH = 84;
  const kpis = [
    {
      val: card.heroKpis.formMain,
      color: "#34d399",
      border: "rgba(52,211,153,0.24)",
      sub1: "L5 form",
      sub2: card.heroKpis.formSub,
    },
    {
      val: card.heroKpis.minMain,
      color: card.heroKpis.minTone === "amber" ? "#fbbf24" : "#34d399",
      border: card.heroKpis.minTone === "amber" ? "rgba(251,191,36,0.34)" : "rgba(52,211,153,0.24)",
      sub1: card.heroKpis.minSub1,
      sub2: card.heroKpis.minSub2,
    },
    {
      val: card.heroKpis.edgeMain,
      color:
        card.heroKpis.edgeTone === "green"
          ? "#34d399"
          : card.heroKpis.edgeTone === "red"
            ? "#fb7185"
            : "#e2e8f0",
      border:
        card.heroKpis.edgeTone === "green"
          ? "rgba(52,211,153,0.24)"
          : card.heroKpis.edgeTone === "red"
            ? "rgba(251,113,133,0.3)"
            : "rgba(148,163,184,0.22)",
      sub1: card.heroKpis.edgeSub1,
      sub2: card.heroKpis.edgeSub2,
    },
  ];

  kpis.forEach((k, idx) => {
    const kx = PAD + idx * (kpiW + kpiGap);
    roundRect(ctx, kx, y, kpiW, kpiH, 12);
    ctx.fillStyle = "rgba(15,23,42,0.82)";
    ctx.fill();
    ctx.strokeStyle = k.border;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textBaseline = "top";
    ctx.font = `700 22px ${SANS}`;
    ctx.fillStyle = k.color;
    ctx.fillText(k.val, kx + 12, y + 12, kpiW - 24);

    ctx.font = `500 11.5px ${SANS}`;
    ctx.fillStyle = "#94a3b8";
    ctx.fillText(k.sub1, kx + 12, y + 46, kpiW - 24);
    ctx.fillText(k.sub2, kx + 12, y + 62, kpiW - 24);
  });

  // 5. Top 5 Fanatics Overs
  y += kpiH + 18;
  ctx.textBaseline = "alphabetic";
  ctx.font = `700 14px ${SANS}`;
  ctx.fillStyle = "#f8fafc";
  ctx.fillText(card.linesSource.live ? "TOP FANATICS OVERS" : "TOP PROJECTED OVERS", PAD, y);
  ctx.textAlign = "right";
  ctx.font = `500 11px ${SANS}`;
  ctx.fillStyle = "#94a3b8";
  ctx.fillText("Last 10 games · dashed line = prop", W - PAD, y);
  ctx.textAlign = "left";

  y += 8;
  const listH = card.props.length * 60;
  roundRect(ctx, PAD, y, INNER, listH, 12);
  ctx.fillStyle = "rgba(15,23,42,0.78)";
  ctx.fill();
  ctx.strokeStyle = "rgba(148,163,184,0.18)";
  ctx.stroke();

  card.props.forEach((row, idx) => {
    const ry = y + idx * 60;
    if (idx > 0) {
      ctx.strokeStyle = "rgba(148,163,184,0.12)";
      ctx.beginPath();
      ctx.moveTo(PAD + 12, ry);
      ctx.lineTo(W - PAD - 12, ry);
      ctx.stroke();
    }

    // Avatar circle
    const avX = PAD + 12;
    const avY = ry + 11;
    ctx.save();
    ctx.beginPath();
    ctx.arc(avX + 19, avY + 19, 19, 0, Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = "#0f172a";
    ctx.fill();
    ctx.clip();
    const pImg = propImgs[idx];
    if (pImg) {
      ctx.drawImage(pImg, avX - 4, avY + 2, 46, 36);
    }
    ctx.restore();

    // Name + Meta + MIN pill
    ctx.textBaseline = "top";
    ctx.font = `700 15px ${SANS}`;
    ctx.fillStyle = "#f8fafc";
    ctx.fillText(row.name, avX + 48, ry + 11, 215);

    const metaTxt = `${row.propLabel} · Szn ${row.sznAvg.toFixed(1)}`;
    ctx.font = `500 12px ${SANS}`;
    ctx.fillStyle = "#94a3b8";
    ctx.fillText(metaTxt, avX + 48, ry + 32);

    if (Math.abs(row.minDelta) >= 2.5) {
      const metaW = ctx.measureText(metaTxt).width;
      const pillX = avX + 48 + metaW + 7;
      const isDown = row.minDelta <= -2.5;
      const pillTxt = `MIN ${isDown ? "↓" : "↑"} ${row.mpgL10.toFixed(1)}m`;
      ctx.font = `700 10px ${MONO}`;
      const mw = ctx.measureText(pillTxt).width + 10;
      roundRect(ctx, pillX, ry + 31, mw, 16, 4);
      ctx.fillStyle = isDown ? "rgba(251,191,36,0.16)" : "rgba(16,185,129,0.16)";
      ctx.fill();
      ctx.fillStyle = isDown ? "#fbbf24" : "#34d399";
      ctx.fillText(pillTxt, pillX + 5, ry + 34);
    }

    // Sparkline bars (10 bars + dashed line)
    const sx = PAD + 320;
    const sy = ry + 14;
    const sw = 114;
    const sh = 30;
    const maxV = Math.max(...row.l10Chrono, row.line * 1.35, 1);
    const barW = 8;
    const barGap = 3;
    row.l10Chrono.forEach((v, bi) => {
      const bx = sx + bi * (barW + barGap);
      const bh = v > 0 ? Math.max(3, (v / maxV) * (sh - 4)) : 2;
      const by = sy + (sh - bh);
      roundRect(ctx, bx, by, barW, bh, 2);
      ctx.fillStyle = v > row.line ? "#34d399" : "#334155";
      ctx.fill();
    });
    const ly = Math.max(sy + 2, Math.min(sy + sh - 2, sy + (sh - (row.line / maxV) * (sh - 4))));
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = "rgba(203,213,225,0.8)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(sx - 2, ly);
    ctx.lineTo(sx + sw, ly);
    ctx.stroke();
    ctx.restore();

    // Hit rate
    const hitX = PAD + 448;
    ctx.font = `700 17px ${MONO}`;
    ctx.fillStyle = row.l10Hits / Math.max(row.l10N, 1) >= 0.6 ? "#34d399" : "#e2e8f0";
    ctx.fillText(`${row.l10Hits}/${row.l10N}`, hitX, ry + 11);
    ctx.font = `500 11px ${SANS}`;
    ctx.fillStyle = "#94a3b8";
    ctx.fillText(`L5: ${row.l5Hits}/${row.l5N}`, hitX, ry + 33);

    // Price chip
    const pTxt = formatPrice(row.price);
    const chipW = 54;
    const chipX = W - PAD - 12 - chipW;
    roundRect(ctx, chipX, ry + 16, chipW, 28, 7);
    const isPlus = row.price != null && row.price > 0;
    ctx.fillStyle = isPlus ? "rgba(16,185,129,0.16)" : "rgba(30,41,59,0.9)";
    ctx.fill();
    ctx.strokeStyle = isPlus ? "rgba(52,211,153,0.45)" : "rgba(148,163,184,0.25)";
    ctx.stroke();
    ctx.font = `700 13px ${MONO}`;
    ctx.fillStyle = isPlus ? "#6ee7b7" : "#f8fafc";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(pTxt, chipX + chipW / 2, ry + 30);
    ctx.textAlign = "left";
  });

  // 6. Key Matchup Edges
  y += listH + 22;
  if (card.edges.length > 0) {
    ctx.textBaseline = "alphabetic";
    ctx.font = `700 14px ${SANS}`;
    ctx.fillStyle = "#f8fafc";
    ctx.fillText("KEY MATCHUP EDGES", PAD, y);
    ctx.textAlign = "right";
    ctx.font = `500 11px ${SANS}`;
    ctx.fillStyle = "#94a3b8";
    ctx.fillText(`${card.defTeam.abbr} defense · #1 toughest · #30 softest`, W - PAD, y);
    ctx.textAlign = "left";

    y += 10;
    const eGap = 10;
    const eW = (INNER - eGap * (card.edges.length - 1)) / card.edges.length;
    const eH = 104;
    card.edges.forEach((e, idx) => {
      const ex = PAD + idx * (eW + eGap);
      const isSoft = e.kind === "soft";
      roundRect(ctx, ex, y, eW, eH, 11);
      ctx.fillStyle = isSoft ? "rgba(6,78,59,0.28)" : "rgba(136,19,55,0.22)";
      ctx.fill();
      ctx.strokeStyle = isSoft ? "rgba(52,211,153,0.38)" : "rgba(251,113,133,0.38)";
      ctx.stroke();

      ctx.textBaseline = "top";
      ctx.font = `700 10px ${SANS}`;
      ctx.fillStyle = isSoft ? "#34d399" : "#fb7185";
      ctx.fillText(isSoft ? "SOFT SPOT" : "TRAP", ex + 12, y + 12);

      ctx.textAlign = "right";
      ctx.font = `700 18px ${MONO}`;
      ctx.fillText(`#${e.rank}`, ex + eW - 12, y + 9);
      ctx.textAlign = "left";

      ctx.font = `700 16px ${SANS}`;
      ctx.fillStyle = "#f8fafc";
      ctx.fillText(e.title, ex + 12, y + 36, eW - 24);

      ctx.font = `500 12px ${SANS}`;
      ctx.fillStyle = "#cbd5e1";
      ctx.fillText(`${e.val.toFixed(1)}${e.unit} ${e.verb}`, ex + 12, y + 59, eW - 24);

      ctx.font = `600 12px ${SANS}`;
      ctx.fillStyle = "#f8fafc";
      ctx.fillText(e.who, ex + 12, y + 79, eW - 24);
    });
    y += eH + 22;
  }

  // 7. Injury Impact
  ctx.textBaseline = "alphabetic";
  ctx.font = `700 14px ${SANS}`;
  ctx.fillStyle = "#f8fafc";
  ctx.fillText("INJURY IMPACT", PAD, y);

  const healthyTeams = card.injuries.filter((t) => t.healthy);
  if (healthyTeams.length > 0) {
    ctx.textAlign = "right";
    ctx.font = `600 12px ${SANS}`;
    ctx.fillStyle = "#34d399";
    const hLabel = healthyTeams.map((t) => `${t.team.shortName}: Healthy`).join("  ·  ");
    ctx.fillText(hLabel, W - PAD, y);
    ctx.textAlign = "left";
  }

  y += 10;
  if (injuredTeams.length > 0) {
    const boxH = estInjHeight;
    roundRect(ctx, PAD, y, INNER, boxH, 12);
    ctx.fillStyle = "rgba(15,23,42,0.78)";
    ctx.fill();
    ctx.strokeStyle = "rgba(148,163,184,0.18)";
    ctx.stroke();

    let iy = y + 12;
    for (const t of injuredTeams) {
      ctx.textBaseline = "top";
      ctx.font = `700 13px ${SANS}`;
      ctx.fillStyle = "#f8fafc";
      ctx.fillText(t.team.shortName, PAD + 14, iy);
      iy += 22;

      const colW = (INNER - 36) / 2;
      t.chips.forEach((chip, ci) => {
        const cx = PAD + 14 + (ci % 2) * (colW + 8);
        const cy = iy + Math.floor(ci / 2) * 28;
        const isOut = chip.badge === "OUT" || chip.badge === "SUSP";

        roundRect(ctx, cx, cy, colW, 24, 6);
        ctx.fillStyle = "rgba(30,41,59,0.7)";
        ctx.fill();

        roundRect(ctx, cx + 4, cy + 4, 42, 16, 4);
        ctx.fillStyle = isOut ? "rgba(244,63,94,0.22)" : "rgba(251,191,36,0.2)";
        ctx.fill();
        ctx.font = `700 9.5px ${MONO}`;
        ctx.fillStyle = isOut ? "#fda4af" : "#fde68a";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(chip.badge, cx + 25, cy + 12);
        ctx.textAlign = "left";

        ctx.font = `600 11.5px ${SANS}`;
        ctx.fillStyle = "#f1f5f9";
        ctx.fillText(`${chip.name} · ${chip.tag}`, cx + 52, cy + 12, colW - 58);
      });
      iy += Math.ceil(t.chips.length / 2) * 28 + 10;
    }
    y += boxH + 14;
  } else {
    y += 10;
  }

  // 8. Bottom Line Banner
  const blText = card.bottomLine.backup
    ? `Lead with ${card.bottomLine.lead} and back it with ${card.bottomLine.backup}, but ${card.bottomLine.caveat}.`
    : `Lead with ${card.bottomLine.lead}, but ${card.bottomLine.caveat}.`;
  ctx.font = `600 13.5px ${SANS}`;
  const blLines = wrapText(ctx, blText, INNER - 28);
  const blBoxH = 38 + blLines.length * 20;

  const blGrad = ctx.createLinearGradient(PAD, y, W - PAD, y + blBoxH);
  blGrad.addColorStop(0, "#065f46");
  blGrad.addColorStop(1, "#0f4c5c");
  roundRect(ctx, PAD, y, INNER, blBoxH, 12);
  ctx.fillStyle = blGrad;
  ctx.fill();
  ctx.strokeStyle = "rgba(52,211,153,0.45)";
  ctx.stroke();

  ctx.textBaseline = "top";
  ctx.font = `700 11px ${SANS}`;
  ctx.fillStyle = "#6ee7b7";
  ctx.fillText("BOTTOM LINE", PAD + 14, y + 12);

  ctx.font = `600 13.5px ${SANS}`;
  ctx.fillStyle = "#f8fafc";
  blLines.forEach((line, i) => {
    ctx.fillText(line, PAD + 14, y + 30 + i * 20);
  });

  // 9. Footer
  const footY = y + blBoxH + 18;
  ctx.textAlign = "center";
  ctx.font = `600 11px ${MONO}`;
  ctx.fillStyle = "#94a3b8";
  ctx.fillText("SHARPSLIPS  ·  sharpslips.onrender.com", W / 2, footY);
  ctx.textAlign = "left";

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Failed to encode PNG."));
    }, "image/png");
  });
}
