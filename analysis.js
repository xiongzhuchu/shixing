/* ============================================================
   StyleLens — local visual style analysis for 拾星
   Reads colour, light, grain, edge structure and composition cues
   from pixels, then maps them to professional style keywords.
   No network, no dependencies. Offline by design.
   ============================================================ */
(function (global) {
  'use strict';

  const CATS = ['色调', '光影', '质感', '构图', '气质'];

  /* Thresholds — tuned against daylight, studio, film and minimal samples. */
  const T = {
    satLow: 0.19,          // mean HSV saturation below this → muted
    satHigh: 0.55,         // above this → vivid
    warm: 0.035,           // mean R-B
    cool: -0.030,
    contrastHigh: 0.205,
    contrastLow: 0.095,
    brightLow: 0.35,
    brightHigh: 0.675,
    grainMid: 0.0075,
    grainHigh: 0.018,
    acutanceSoft: 0.075,
    acutanceSharp: 0.17,
    detailMinimal: 0.030,
    detailHigh: 0.095,
    flatness: 0.42,
    symmetry: 0.88,
    centerFocus: 1.35
  };

  /* ───────────────────────── small utils ───────────────────────── */
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const round4 = v => Math.round(v * 10000) / 10000;

  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const l = (mx + mn) / 2, d = mx - mn;
    let h = 0, s = 0;
    if (d > 1e-6) {
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      if (mx === r) h = ((g - b) / d + (g < b ? 6 : 0));
      else if (mx === g) h = ((b - r) / d + 2);
      else h = ((r - g) / d + 4);
      h *= 60;
    }
    return [h, s, l];
  }
  function rgbToHex(r, g, b) {
    return '#' + [r, g, b].map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
  }
  function hslToHex(h, s, l) {
    h = ((h % 360) + 360) % 360;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs((h / 60) % 2 - 1));
    const m = l - c / 2;
    let r = 0, g = 0, b = 0;
    if (h < 60) [r, g, b] = [c, x, 0];
    else if (h < 120) [r, g, b] = [x, c, 0];
    else if (h < 180) [r, g, b] = [0, c, x];
    else if (h < 240) [r, g, b] = [0, x, c];
    else if (h < 300) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];
    return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
  }

  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }
  function sourceSize(src) {
    return {
      w: src.width || src.naturalWidth || src.videoWidth || 1,
      h: src.height || src.naturalHeight || src.videoHeight || 1
    };
  }
  function drawScaled(source, maxSide) {
    const { w: sw, h: sh } = sourceSize(source);
    const k = Math.min(1, maxSide / Math.max(sw, sh));
    const w = Math.max(4, Math.round(sw * k));
    const h = Math.max(4, Math.round(sh * k));
    const canvas = makeCanvas(w, h);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, w, h);
    return { canvas, ctx, w, h };
  }

  /* ───────────────────────── palette (k-means) ───────────────────────── */
  function quantizePalette(pixels, k) {
    if (!pixels.length) return [];
    k = Math.min(k, pixels.length);
    const centers = [pixels[0].slice()];
    while (centers.length < k) {
      let best = null, bestD = -1;
      const step = Math.max(1, Math.floor(pixels.length / 500));
      for (let i = 0; i < pixels.length; i += step) {
        const p = pixels[i];
        let dmin = Infinity;
        for (const c of centers) {
          const dr = p[0] - c[0], dg = p[1] - c[1], db = p[2] - c[2];
          const d = dr * dr + dg * dg + db * db;
          if (d < dmin) dmin = d;
        }
        if (dmin > bestD) { bestD = dmin; best = p; }
      }
      if (!best) break;
      centers.push(best.slice());
    }
    const assign = new Int32Array(pixels.length);
    for (let iter = 0; iter < 9; iter++) {
      const sums = centers.map(() => [0, 0, 0, 0]);
      for (let i = 0; i < pixels.length; i++) {
        const p = pixels[i];
        let bi = 0, bd = Infinity;
        for (let ci = 0; ci < centers.length; ci++) {
          const c = centers[ci];
          const dr = p[0] - c[0], dg = p[1] - c[1], db = p[2] - c[2];
          const d = dr * dr + dg * dg + db * db;
          if (d < bd) { bd = d; bi = ci; }
        }
        assign[i] = bi;
        const s = sums[bi];
        s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++;
      }
      for (let ci = 0; ci < centers.length; ci++) {
        const s = sums[ci];
        if (s[3]) centers[ci] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]];
      }
    }
    const counts = new Array(centers.length).fill(0);
    for (let i = 0; i < assign.length; i++) counts[assign[i]]++;

    const clusters = centers
      .map((c, i) => ({ r: c[0], g: c[1], b: c[2], count: counts[i] }))
      .filter(c => c.count > 0)
      .sort((a, b) => b.count - a.count);

    const merged = [];
    for (const c of clusters) {
      const near = merged.find(m => (m.r - c.r) ** 2 + (m.g - c.g) ** 2 + (m.b - c.b) ** 2 < 38 * 38);
      if (near) {
        const tot = near.count + c.count;
        near.r = (near.r * near.count + c.r * c.count) / tot;
        near.g = (near.g * near.count + c.g * c.count) / tot;
        near.b = (near.b * near.count + c.b * c.count) / tot;
        near.count = tot;
      } else {
        merged.push({ ...c });
      }
    }
    merged.sort((a, b) => b.count - a.count);
    const total = pixels.length;
    return merged.slice(0, 6).map(c => ({
      r: c.r, g: c.g, b: c.b,
      hex: rgbToHex(c.r, c.g, c.b),
      ratio: +(c.count / total).toFixed(3)
    }));
  }

  function samplePixels(ctx, w, h, maxSamples) {
    const data = ctx.getImageData(0, 0, w, h).data;
    const total = w * h;
    const step = Math.max(1, Math.floor(total / maxSamples));
    const pixels = [];
    for (let i = 0; i < total; i += step) {
      const o = i * 4;
      if (data[o + 3] < 200) continue;
      pixels.push([data[o], data[o + 1], data[o + 2]]);
    }
    return pixels;
  }

  /* Pick a halo colour from the palette: prefer chromatic mid-tones. */
  function pickAccent(palette) {
    let best = null, bestScore = -1;
    for (const p of palette) {
      const [, s, l] = rgbToHsl(p.r, p.g, p.b);
      if (s < 0.16 || l < 0.14 || l > 0.84) continue;
      const score = s * (1 - Math.abs(l - 0.52) * 1.15) * (0.65 + Math.min(0.35, p.ratio));
      if (score > bestScore) { bestScore = score; best = p; }
    }
    if (!best) return '';
    const [h, s, l] = rgbToHsl(best.r, best.g, best.b);
    return hslToHex(h, clamp(s * 1.12 + 0.06, 0, 0.9), clamp(l, 0.36, 0.66));
  }

  /* Cheap palette for a freshly uploaded image (used for the halo). */
  function quickLook(source) {
    const { ctx, w, h } = drawScaled(source, 56);
    const pixels = samplePixels(ctx, w, h, 1800);
    const palette = quantizePalette(pixels, 5);
    return {
      palette: palette.map(({ hex, ratio }) => ({ hex, ratio })),
      accent: pickAccent(palette)
    };
  }

  /* ───────────────────────── full analysis ───────────────────────── */
  const FAMILY_NAMES = {
    red: '红', orange: '橙', yellow: '金黄', green: '绿',
    teal: '青', blue: '蓝', purple: '紫', pink: '粉', none: '无彩'
  };
  function familyOf(hue) {
    if (hue < 20 || hue >= 345) return 'red';
    if (hue < 45) return 'orange';
    if (hue < 70) return 'yellow';
    if (hue < 160) return 'green';
    if (hue < 195) return 'teal';
    if (hue < 255) return 'blue';
    if (hue < 290) return 'purple';
    return 'pink';
  }

  function corr(a, b) {
    const n = a.length;
    if (!n) return 0;
    let ma = 0, mb = 0;
    for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
    ma /= n; mb /= n;
    let num = 0, da = 0, db = 0;
    for (let i = 0; i < n; i++) {
      const x = a[i] - ma, y = b[i] - mb;
      num += x * y; da += x * x; db += y * y;
    }
    return (da > 1e-9 && db > 1e-9) ? num / Math.sqrt(da * db) : 0;
  }

  function analyze(source) {
    const { w: ow, h: oh } = sourceSize(source);

    /* ---- colour statistics at 128px ---- */
    const small = drawScaled(source, 128);
    const sd = small.ctx.getImageData(0, 0, small.w, small.h).data;
    const sw = small.w, sh = small.h;
    let n = 0, sumL = 0, sumL2 = 0, sumS = 0, sumWarm = 0;
    let satN = 0, satSum = 0, warmN = 0, warmSum = 0;
    let sumRG = 0, sumRG2 = 0, sumYB = 0, sumYB2 = 0;
    let shadowN = 0, shadowWarm = 0, hiN = 0, hiWarm = 0;
    let clipHi = 0, clipLo = 0;
    const hueBins = new Float64Array(36);
    let chromaWeight = 0;
    const sample = [];

    for (let i = 0; i < sw * sh; i++) {
      const o = i * 4;
      if (sd[o + 3] < 200) continue;
      const r = sd[o], g = sd[o + 1], b = sd[o + 2];
      const rn = r / 255, gn = g / 255, bn = b / 255;
      const l = 0.2126 * rn + 0.7152 * gn + 0.0722 * bn;
      const mx = Math.max(rn, gn, bn), mn = Math.min(rn, gn, bn);
      const s = mx <= 0 ? 0 : (mx - mn) / mx;

      n++;
      sumL += l; sumL2 += l * l; sumS += s; sumWarm += (r - b) / 255;
      /* chromatic read: ignore the deep blacks of night/space scenes */
      if (l > 0.10) { satN++; satSum += s; warmN++; warmSum += (r - b) / 255; }

      const rg = r - g, yb = 0.5 * (r + g) - b;
      sumRG += rg; sumRG2 += rg * rg; sumYB += yb; sumYB2 += yb * yb;

      if (l < 0.30) { shadowN++; shadowWarm += (r - b) / 255; }
      if (l > 0.70) { hiN++; hiWarm += (r - b) / 255; }
      if (l > 0.965) clipHi++;
      if (l < 0.035) clipLo++;

      if (s > 0.12 && mx > 0.12) {
        let H;
        if (mx === rn) H = ((gn - bn) / (mx - mn) + (gn < bn ? 6 : 0)) * 60;
        else if (mx === gn) H = ((bn - rn) / (mx - mn) + 2) * 60;
        else H = ((rn - gn) / (mx - mn) + 4) * 60;
        H = (H + 360) % 360;
        const wt = s * mx;
        hueBins[Math.min(35, Math.floor(H / 10))] += wt;
        chromaWeight += wt;
      }
      if (i % 3 === 0) sample.push([r, g, b]);
    }

    const safeN = Math.max(1, n);
    const brightness = sumL / safeN;
    const contrast = Math.sqrt(Math.max(0, sumL2 / safeN - brightness * brightness));
    const saturation = satN ? satSum / satN : sumS / safeN;
    const warmth = warmN ? warmSum / warmN : sumWarm / safeN;

    const meanRG = sumRG / safeN, meanYB = sumYB / safeN;
    const stdRG = Math.sqrt(Math.max(0, sumRG2 / safeN - meanRG * meanRG));
    const stdYB = Math.sqrt(Math.max(0, sumYB2 / safeN - meanYB * meanYB));
    const colorfulness = clamp(
      (Math.sqrt(stdRG * stdRG + stdYB * stdYB) + 0.3 * Math.sqrt(meanRG * meanRG + meanYB * meanYB)) / 110,
      0, 1
    );

    const famW = { red: 0, orange: 0, yellow: 0, green: 0, teal: 0, blue: 0, purple: 0, pink: 0 };
    for (let i = 0; i < 36; i++) famW[familyOf(i * 10 + 5)] += hueBins[i];
    const famKeys = Object.keys(famW);
    const dominantFamily = chromaWeight > 0
      ? famKeys.reduce((a, b) => (famW[a] >= famW[b] ? a : b))
      : 'none';
    const hueDominance = chromaWeight > 0 ? famW[dominantFamily] / chromaWeight : 0;
    const hueFamilies = chromaWeight > 0
      ? famKeys.filter(k => famW[k] / chromaWeight >= 0.12).length
      : 0;
    const coolShare = chromaWeight > 0 ? (famW.teal + famW.blue + famW.purple) / chromaWeight : 0;
    const warmShare = chromaWeight > 0 ? (famW.red + famW.orange + famW.yellow) / chromaWeight : 0;

    const shadowWarmMean = shadowN ? shadowWarm / shadowN : 0;
    const highlightWarmMean = hiN ? hiWarm / hiN : 0;

    /* ---- edge / grain / structure at 512px ---- */
    const big = drawScaled(source, 512);
    const bw = big.w, bh = big.h;
    const bd = big.ctx.getImageData(0, 0, bw, bh).data;
    const gray = new Float32Array(bw * bh);
    for (let i = 0; i < bw * bh; i++) {
      const o = i * 4;
      gray[i] = (0.2126 * bd[o] + 0.7152 * bd[o + 1] + 0.0722 * bd[o + 2]) / 255;
    }

    let detailSum = 0, mag2Sum = 0, flat = 0, cnt = 0;
    let centerSum = 0, centerCnt = 0, outerSum = 0, outerCnt = 0;
    let grainSum = 0, grainSum2 = 0, grainN = 0;
    const cx0 = bw * 0.25, cx1 = bw * 0.75, cy0 = bh * 0.25, cy1 = bh * 0.75;

    for (let y = 1; y < bh - 1; y++) {
      for (let x = 1; x < bw - 1; x++) {
        const i = y * bw + x;
        const gx = (gray[i - bw + 1] + 2 * gray[i + 1] + gray[i + bw + 1]) - (gray[i - bw - 1] + 2 * gray[i - 1] + gray[i + bw - 1]);
        const gy = (gray[i + bw - 1] + 2 * gray[i + bw] + gray[i + bw + 1]) - (gray[i - bw - 1] + 2 * gray[i - bw] + gray[i - bw + 1]);
        const mag = Math.sqrt(gx * gx + gy * gy) / 4;

        detailSum += mag;
        mag2Sum += mag * mag;
        if (mag < 0.02 && gray[i] > 0.22) flat++;
        cnt++;

        const inCenter = x > cx0 && x < cx1 && y > cy0 && y < cy1;
        if (inCenter) { centerSum += mag; centerCnt++; }
        else { outerSum += mag; outerCnt++; }

        const g0 = gray[i];
        if (mag < 0.05 && g0 > 0.05 && g0 < 0.98) {
          const blur = (
            gray[i - bw - 1] + 2 * gray[i - bw] + gray[i - bw + 1] +
            2 * gray[i - 1] + 4 * g0 + 2 * gray[i + 1] +
            gray[i + bw - 1] + 2 * gray[i + bw] + gray[i + bw + 1]
          ) / 16;
          const resid = g0 - blur;
          if (Math.abs(resid) < 0.09) {
            grainSum += resid;
            grainSum2 += resid * resid;
            grainN++;
          }
        }
      }
    }

    const detail = cnt ? detailSum / cnt : 0;
    const acutance = detailSum > 1e-9 ? mag2Sum / detailSum : 0;
    const flatness = cnt ? flat / cnt : 0;
    const centerFocus = outerCnt && outerSum > 1e-9
      ? clamp((centerSum / centerCnt) / (outerSum / outerCnt), 0.4, 2.6)
      : 1;
    let grain = 0;
    if (grainN > 200) {
      const gm = grainSum / grainN;
      grain = Math.sqrt(Math.max(0, grainSum2 / grainN - gm * gm));
    }

    /* ---- symmetry at 96px ---- */
    let symmetry = 0;
    try {
      const sym = drawScaled(source, 96);
      const d96 = sym.ctx.getImageData(0, 0, sym.w, sym.h).data;
      const gw = sym.w, gh = sym.h;
      const gs = new Float32Array(gw * gh);
      for (let i = 0; i < gw * gh; i++) {
        const o = i * 4;
        gs[i] = (0.2126 * d96[o] + 0.7152 * d96[o + 1] + 0.0722 * d96[o + 2]) / 255;
      }
      const mirrorX = new Float32Array(gw * gh);
      const mirrorY = new Float32Array(gw * gh);
      for (let y = 0; y < gh; y++) {
        for (let x = 0; x < gw; x++) {
          mirrorX[y * gw + x] = gs[y * gw + (gw - 1 - x)];
          mirrorY[y * gw + x] = gs[(gh - 1 - y) * gw + x];
        }
      }
      symmetry = Math.max(corr(gs, mirrorX), corr(gs, mirrorY));
    } catch (e) { /* keep 0 */ }

    /* ---- palette ---- */
    const palette = quantizePalette(sample, 6);

    const metrics = {
      width: ow, height: oh, aspect: round4(ow / oh),
      brightness: round4(brightness),
      contrast: round4(contrast),
      saturation: round4(saturation),
      colorfulness: round4(colorfulness),
      warmth: round4(warmth),
      grain: round4(grain),
      detail: round4(detail),
      acutance: round4(acutance),
      flatness: round4(flatness),
      centerFocus: round4(centerFocus),
      symmetry: round4(symmetry),
      clippedHigh: round4(clipHi / safeN),
      clippedLow: round4(clipLo / safeN),
      shadowWarm: round4(shadowWarmMean),
      highlightWarm: round4(highlightWarmMean),
      hueDominance: round4(hueDominance),
      dominantHueShare: round4(hueDominance),
      coolShare: round4(coolShare),
      warmShare: round4(warmShare),
      hueFamilies,
      dominantHue: FAMILY_NAMES[dominantFamily] || '无彩',
      dominantHueKey: dominantFamily
    };

    return {
      metrics,
      palette: palette.map(({ hex, ratio }) => ({ hex, ratio })),
      accent: pickAccent(palette),
      keywords: keywordsFromMetrics(metrics)
    };
  }

  /* ───────────────────────── keyword mapping ───────────────────────── */
  function kw(zh, en, category, score, why) {
    return { zh, en, category, score, why };
  }

  function keywordsFromMetrics(m) {
    const list = [];
    const pct = v => Math.round(clamp(v, 0, 1) * 100) + '%';
    const hue = m.dominantHueKey;

    /* 色调 */
    const pastelish = m.saturation >= 0.12 && m.saturation <= 0.50 && m.brightness > 0.58 && m.contrast < 0.22;
    if (m.saturation < 0.105) list.push(kw('近乎无彩', 'Near-monochrome', '色调', 3.2, `平均饱和仅 ${pct(m.saturation)}`));
    else if (m.saturation < T.satLow && !pastelish) list.push(kw('低饱和莫兰迪', 'Morandi Palette', '色调', 3.2, `平均饱和 ${pct(m.saturation)}`));
    else if (m.saturation > T.satHigh) list.push(kw('高饱和鲜活', 'Vivid Saturation', '色调', 3.2, `平均饱和 ${pct(m.saturation)}`));

    if (pastelish) list.push(kw('奶油粉彩', 'Creamy Pastel', '色调', 3.0, '明亮、柔和、低反差'));
    if (m.hueFamilies >= 3 && m.colorfulness > 0.34) {
      list.push(kw('多元撞色', 'Polychromatic', '色调', 2.8, `${m.hueFamilies} 个色相家族`));
    }
    if (m.saturation > 0.20 && m.hueDominance > 0.66) {
      list.push(kw('单色倾向', 'Monochromatic', '色调', 2.9, `主色相占 ${pct(m.hueDominance)}`));
    }
    const warmish = m.warmth > T.warm || (m.warmShare > 0.62 && m.warmth > -0.02);
    const coolish = m.warmth < T.cool || (m.coolShare > 0.60 && m.warmth < 0.045);
    if (warmish && coolish) list.push(kw('冷暖交织', 'Warm–Cool Contrast', '色调', 2.5, '暖色与冷色同时在场'));
    else if (warmish) list.push(kw('暖调', 'Warm Tone', '色调', 2.6, '整体偏暖'));
    else if (coolish) list.push(kw('冷调', 'Cool Tone', '色调', 2.6, '整体偏冷'));
    else list.push(kw('中性色温', 'Neutral Tone', '色调', 1.5, '冷暖平衡'));

    if (m.shadowWarm < -0.04 && m.highlightWarm > 0.065 && m.contrast > 0.15 && m.saturation > 0.16) {
      list.push(kw('青橙电影感', 'Teal & Orange', '色调', 3.1, '冷阴影配暖高光'));
    }
    if ((hue === 'green' || hue === 'teal') && m.dominantHueShare > 0.34 && m.saturation > 0.14) {
      list.push(kw('植物绿意', 'Botanical Green', '色调', 2.6, `绿色系占 ${pct(m.dominantHueShare)}`));
    }
    if (['orange', 'yellow', 'red'].includes(hue) && m.saturation > 0.18 && m.saturation < 0.58 && m.brightness < 0.6 && m.dominantHueShare > 0.3) {
      list.push(kw('大地色系', 'Earthy Palette', '色调', 2.4, '暖棕与赭黄主导'));
    }

    /* 光影 */
    if (m.contrast > T.contrastHigh) list.push(kw('高反差戏剧光', 'Chiaroscuro', '光影', 3.2, `明暗对比 ${pct(m.contrast / 0.32)}`));
    else if (m.contrast < T.contrastLow) list.push(kw('柔光低反差', 'Soft Low Contrast', '光影', 2.9, `对比仅 ${pct(m.contrast / 0.32)}`));
    if (m.brightness < T.brightLow) list.push(kw('低调暗调', 'Low-key', '光影', 3.0, `平均明度 ${pct(m.brightness)}`));
    if (m.brightness > T.brightHigh) list.push(kw('高调明亮', 'High-key', '光影', 2.9, `平均明度 ${pct(m.brightness)}`));
    if (m.clippedHigh > 0.055) list.push(kw('高光溢光', 'Blown Highlights', '光影', 2.2, `高光溢出 ${pct(m.clippedHigh)}`));

    /* 质感 */
    if (m.grain > T.grainHigh) list.push(kw('胶片颗粒', 'Film Grain', '质感', 3.3, '明显的高频颗粒'));
    else if (m.grain > T.grainMid) list.push(kw('细腻颗粒', 'Fine Grain', '质感', 2.4, '轻微颗粒质感'));
    if (m.acutance > T.acutanceSharp && m.grain < T.grainHigh) {
      list.push(kw('锐利清晰', 'Crisp & Sharp', '质感', 2.9, '边缘硬朗、细节干净'));
    }
    if (m.acutance < T.acutanceSoft && m.contrast < 0.2) {
      list.push(kw('柔焦朦胧', 'Soft Focus', '质感', 2.8, '边缘柔和、轮廓弥散'));
    }
    if (m.brightness < 0.40 && m.colorfulness > 0.25 && m.saturation > 0.18 && m.detail < 0.025 && m.flatness < 0.30) {
      list.push(kw('彩尘肌理', 'Chromatic Dust', '质感', 2.8, '暗底中散布彩色颗粒'));
    }
    if (m.detail < 0.015 && m.flatness > 0.45 && m.grain < 0.005 && m.acutance < 0.22) {
      list.push(kw('平滑渐变', 'Smooth Gradient', '质感', 2.3, '大面积平滑过渡'));
    }
    if (m.grain < 0.006 && m.flatness > 0.35 && m.acutance > 0.1) {
      list.push(kw('数码洁净', 'Clean Digital', '质感', 2.2, '画面平滑、边缘干净'));
    }

    /* 构图 */
    if (m.detail < T.detailMinimal && m.flatness > 0.3) list.push(kw('极简构成', 'Minimal Composition', '构图', 3.0, `结构密度 ${m.detail.toFixed(3)}`));
    if (m.flatness > T.flatness && m.detail < T.detailHigh * 1.2 && m.colorfulness < 0.58) list.push(kw('大留白', 'Negative Space', '构图', 3.1, `留白区域 ${pct(m.flatness)}`));
    if (m.detail > T.detailHigh) list.push(kw('满版繁复', 'Maximal Detail', '构图', 2.9, `结构密度 ${m.detail.toFixed(3)}`));
    if (m.centerFocus > T.centerFocus && m.detail > 0.05) list.push(kw('主体居中', 'Center-weighted', '构图', 2.6, '视觉重心集中在中央'));
    if (m.symmetry > T.symmetry) list.push(kw('对称秩序', 'Symmetric Frame', '构图', 2.5, '上下或左右高度对称'));
    if (m.aspect > 1.55) list.push(kw('宽幅电影感', 'Cinematic Wide', '构图', 2.2, `画幅比 ${m.aspect.toFixed(2)} : 1`));
    if (m.aspect < 0.72) list.push(kw('竖幅叙事', 'Vertical Frame', '构图', 2.1, `画幅比 1 : ${(1 / m.aspect).toFixed(2)}`));
    if (m.centerFocus < 0.82 && m.detail > 0.075) list.push(kw('环境铺陈', 'Environmental Frame', '构图', 2.4, '细节分布在边缘与背景'));

    /* 气质 */
    const grainy = m.grain > T.grainMid;
    if (m.warmth > 0.04 && m.saturation < 0.42 && (grainy || m.brightness < 0.55)) {
      list.push(kw('复古怀旧', 'Vintage Nostalgia', '气质', 2.9, '暖调、低饱和与胶片感'));
    }
    if (m.brightness > 0.6 && m.contrast < 0.16 && m.saturation < 0.46) {
      list.push(kw('治愈系', 'Healing & Gentle', '气质', 2.9, '明亮柔和，没有攻击性'));
    }
    if (m.saturation > 0.5 && m.contrast > 0.17) list.push(kw('波普活力', 'Pop Energy', '气质', 2.7, '高饱和与强对比'));
    if (m.warmth < -0.025 && m.contrast > 0.18 && m.saturation < 0.45) {
      list.push(kw('未来冷感', 'Cool Futurism', '气质', 2.7, '冷调、克制、有秩序'));
    }
    if (m.saturation < 0.25 && m.brightness < 0.5) list.push(kw('沉静克制', 'Quiet Restraint', '气质', 2.6, '低饱和与暗调'));
    if (m.brightness > 0.58 && m.saturation >= 0.22 && m.saturation <= 0.52 && m.contrast < 0.2 && m.acutance < 0.18) {
      list.push(kw('梦幻柔彩', 'Dreamy Pastel', '气质', 2.6, '柔和粉彩与朦胧边缘'));
    }
    if (hue === 'green' && m.dominantHueShare > 0.34 && m.saturation > 0.13) list.push(kw('自然植物系', 'Botanical', '气质', 2.8, '绿色主导，有生长感'));
    if (m.saturation < 0.3 && m.warmth < -0.02 && m.detail > 0.08) list.push(kw('都市冷感', 'Urban Cool', '气质', 2.4, '低饱和冷调与密集结构'));

    /* ---- choose a balanced set ---- */
    const byCat = new Map(CATS.map(c => [c, []]));
    for (const k of list) (byCat.get(k.category) || byCat.get('气质')).push(k);
    for (const arr of byCat.values()) arr.sort((a, b) => b.score - a.score);

    const picked = [];
    const counts = new Map(CATS.map(c => [c, 0]));
    for (const cat of CATS) {
      const top = byCat.get(cat)[0];
      if (top) { picked.push(top); counts.set(cat, 1); }
    }
    const rest = [];
    for (const cat of CATS) rest.push(...byCat.get(cat).slice(1));
    rest.sort((a, b) => b.score - a.score);
    for (const k of rest) {
      if (picked.length >= 8) break;
      const c = counts.get(k.category) || 0;
      if (c >= 2) continue;
      picked.push(k);
      counts.set(k.category, c + 1);
    }
    /* rare images with very few signals: let lower-confidence tags fill in */
    if (picked.length < 5) {
      const leftovers = rest.filter(k => !picked.includes(k));
      for (const k of leftovers) {
        if (picked.length >= 5) break;
        picked.push(k);
      }
    }

    picked.sort((a, b) => CATS.indexOf(a.category) - CATS.indexOf(b.category) || b.score - a.score);
    return picked.map(({ zh, en, category, why }) => ({ zh, en, category, why }));
  }

  const StyleLens = {
    analyze,
    quickLook,
    keywordsFromMetrics,
    CATS,
    thresholds: T
  };

  global.StyleLens = StyleLens;
  if (typeof module !== 'undefined' && module.exports) module.exports = StyleLens;
})(typeof window !== 'undefined' ? window : globalThis);
