// Corte 2D del ojo: ilustración anatómica (se pinta una vez y se guarda) y trazado de rayos.
// Coordenadas locales: eje óptico en y = 0, la luz entra por la izquierda, fóvea en x = 108.
const corte2d = (() => {
  const GLOBE = { x: 6, r: 113 }, RETINA_R = 102, LIMBUS = { x: -98, y: 44 };
  const TAU = Math.PI * 2;
  let cache = null, cacheKey = '';

  function seeded(seed) {
    return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  }

  function paintAnatomy(g) {
    const rnd = seeded(91);
    const radial = (x0, y0, r0, x1, y1, r1, stops) => {
      const f = g.createRadialGradient(x0, y0, r0, x1, y1, r1);
      stops.forEach(([at, color]) => f.addColorStop(at, color));
      return f;
    };
    const linear = (x0, y0, x1, y1, stops) => {
      const f = g.createLinearGradient(x0, y0, x1, y1);
      stops.forEach(([at, color]) => f.addColorStop(at, color));
      return f;
    };
    const fill = (path, style) => { g.fillStyle = style; g.fill(path); };
    const stroke = (path, style, width) => { g.strokeStyle = style; g.lineWidth = width; g.stroke(path); };
    const mirrored = draw => { for (const side of [1, -1]) { g.save(); g.scale(1, side); draw(side); g.restore(); } };
    const clipped = (path, draw) => { g.save(); g.clip(path); draw(); g.restore(); };
    g.lineCap = 'round'; g.lineJoin = 'round';

    // El limbo abre la pared del globo hacia la córnea.
    const gap = Math.atan2(LIMBUS.y, LIMBUS.x - GLOBE.x);
    const band = (r0, r1, end = gap) => {
      const p = new Path2D();
      p.arc(GLOBE.x, 0, r1, -end, end); p.arc(GLOBE.x, 0, r0, end, -end, true); p.closePath();
      return p;
    };

    // Músculos rectos superior e inferior.
    mirrored(() => {
      const belly = new Path2D('M-62 91 C-30 118 14 127 52 114 C92 101 130 84 160 70 L164 80 C132 97 96 116 54 128 C8 139 -40 122 -66 95Z');
      fill(belly, linear(-66, 0, 164, 0, [[0, '#dccbb9'], [0.16, '#c79f8e'], [0.32, '#8e3a32'], [1, '#5e211e']]));
      clipped(belly, () => {
        for (let i = 0; i < 90; i++) {
          const y = 92 + rnd() * 46;
          stroke(new Path2D(`M-64 ${y - 30} C-30 ${y - 2} 14 ${y + 6} 54 ${y - 4} C94 ${y - 16} 130 ${y - 36} 166 ${y - 52}`), rnd() > 0.5 ? 'rgba(255,190,170,.16)' : 'rgba(40,6,6,.24)', 0.4 + rnd());
        }
      });
      stroke(belly, 'rgba(30,8,8,.5)', 0.6);
    });

    // Nervio óptico con vaina dural, fibras y vasos centrales.
    const nerve = new Path2D('M98 26 C124 34 146 48 168 68 L156 88 C138 72 118 60 92 56Z');
    fill(nerve, linear(134, 34, 118, 74, [[0, '#cfc2ae'], [0.14, '#9c8a76'], [0.2, '#ecd3a6'], [0.8, '#dcb884'], [0.86, '#8f7c68'], [1, '#b8aa96']]));
    clipped(nerve, () => {
      for (let i = 0; i < 34; i++) {
        const t = 0.2 + 0.6 * i / 33, w = 30 * t, k = 20 * t;
        stroke(new Path2D(`M98 ${26 + w} C124 ${34 + w * 0.9} 146 ${48 + k * 1.1} ${168 - 12 * t} ${68 + k}`), i % 2 ? 'rgba(150,96,50,.35)' : 'rgba(255,238,204,.35)', 0.6);
      }
      stroke(new Path2D('M92 39 C120 47 142 60 164 77'), '#a83227', 1.3);
      stroke(new Path2D('M92 42 C119 50 140 63 162 80'), '#46182a', 1.5);
    });
    stroke(nerve, 'rgba(30,20,16,.6)', 0.7);

    // Interior: hemisferio del fondo con sus vasos, oscuro para que los rayos resalten.
    const inside = new Path2D(); inside.arc(GLOBE.x, 0, RETINA_R + 1, 0, TAU);
    fill(inside, radial(46, -6, 8, 6, 0, RETINA_R, [[0, '#6e2d26'], [0.45, '#54211f'], [0.85, '#331619'], [1, '#210f13']]));
    clipped(inside, () => {
      const vessel = (x, y, angle, width, depth, color, pull) => {
        for (let i = 0; i < 44 && width > 0.16; i++) {
          angle += (rnd() - 0.5) * 0.3 + pull;
          const nx = x + Math.cos(angle) * 3.4, ny = y + Math.sin(angle) * 3.4;
          stroke(new Path2D(`M${x} ${y} L${nx} ${ny}`), color, width);
          x = nx; y = ny; width *= 0.96;
          if (depth && rnd() < 0.14) vessel(x, y, angle + (rnd() > 0.5 ? 0.6 : -0.6), width * 0.6, depth - 1, color, 0);
        }
      };
      for (const [a, w, pull] of [[-2.0, 1.5, -0.012], [-2.6, 1.1, 0], [-1.6, 1.1, -0.02], [2.5, 1.3, 0.004], [1.9, 1.2, 0.012], [3.05, 0.7, 0]]) {
        vessel(99, 37, a, w, 3, 'rgba(26,6,10,.55)', pull);
        vessel(99, 35, a + 0.1, w * 0.7, 3, 'rgba(190,70,54,.4)', pull);
      }
      // Volumen del vítreo: más luz arriba, sombra en el borde.
      fill(inside, radial(-20, -60, 4, -10, -40, 110, [[0, 'rgba(190,225,240,.16)'], [0.5, 'rgba(150,200,225,.05)'], [1, 'rgba(0,0,0,0)']]));
    });

    // Pared: esclera fibrosa, coroides vascular, epitelio pigmentario y retina en capas.
    const sclera = band(107, GLOBE.r);
    fill(sclera, linear(0, -GLOBE.r, 0, GLOBE.r, [[0, '#f8f1e4'], [0.5, '#d9ccba'], [1, '#a59684']]));
    clipped(sclera, () => {
      for (let i = 0; i < 620; i++) {
        const a = rnd() * TAU, p = new Path2D(); p.arc(GLOBE.x, 0, 107 + rnd() * 6, a, a + 0.04 + rnd() * 0.14);
        stroke(p, rnd() > 0.5 ? 'rgba(255,253,246,.45)' : 'rgba(120,92,74,.26)', 0.25 + rnd() * 0.5);
      }
    });
    const choroid = band(104.3, 107.2, gap - 0.04);
    fill(choroid, '#4c1716');
    for (let i = 0; i < 260; i++) {
      const a = (rnd() * 2 - 1) * (gap - 0.06), r = 104.9 + rnd() * 1.8, p = new Path2D();
      p.ellipse(GLOBE.x + Math.cos(a) * r, Math.sin(a) * r, 0.5 + rnd() * 1.6, 0.4 + rnd() * 0.45, a + Math.PI / 2, 0, TAU);
      fill(p, rnd() > 0.35 ? '#a03529' : '#260b0c');
    }
    const ora = 2.13;
    fill(band(RETINA_R - 0.6, 104, ora), '#e3a27c');
    for (const [r, color, w] of [[103.8, '#1d0c0a', 0.7], [103.1, '#b3614b', 0.4], [102.5, '#f6cba9', 0.4], [101.9, '#a85a45', 0.35], [101.4, '#f3bd99', 0.5]]) {
      const p = new Path2D(); p.arc(GLOBE.x, 0, r, -ora, ora); stroke(p, color, w);
    }
    // Fóvea: depresión central. Papila: entrada del nervio.
    fill(new Path2D('M107 -9 C105.6 -5 107.6 -2.4 108.6 0 C107.6 2.4 105.6 5 107 9 L110 9 L110 -9Z'), '#9c4030');
    stroke(new Path2D('M107 -9 C105.6 -5 107.6 -2.4 108.6 0 C107.6 2.4 105.6 5 107 9'), '#f3bd99', 0.6);
    fill(new Path2D('M103 29 C99 34 102 38 99 42 C96.5 46 97 49 94.5 53 L104 60 L116 36Z'), linear(96, 40, 114, 46, [[0, '#f7dcae'], [1, '#dcb884']]));
    for (let i = 0; i < 7; i++) stroke(new Path2D(`M${106.5 - i * 1.25} ${33 + i * 3.1} l2.6 1.1`), 'rgba(120,70,40,.55)', 0.5);

    // Cuerpo ciliar, zónula e iris, a ambos lados de la pupila.
    mirrored(() => {
      const ciliary = new Path2D('M-88 49 C-80 62 -66 76 -48 87 C-52 78 -57 71 -59 63 Q-62 66 -62 59 Q-66 61 -65 54 Q-70 56 -70 49 Q-76 50 -80 44Z');
      fill(ciliary, linear(-86, 50, -52, 76, [[0, '#8c4f42'], [0.5, '#a9624f'], [1, '#6a3229']]));
      clipped(ciliary, () => {
        for (let i = 0; i < 46; i++) {
          const o = rnd() * 16;
          stroke(new Path2D(`M${-88 + o} ${48 + rnd() * 6} Q${-70 + o * 0.6} ${66 - o * 0.4} ${-48 + rnd() * 4} ${88 - o}`), rnd() > 0.5 ? 'rgba(240,176,150,.28)' : 'rgba(60,18,14,.3)', 0.5);
        }
      });
      stroke(new Path2D('M-48 87 C-52 78 -57 71 -59 63 Q-62 66 -62 59 Q-66 61 -65 54 Q-70 56 -70 49 Q-76 50 -80 44'), '#2b120e', 1.1);
      for (let i = 0; i < 13; i++) {
        const t = i / 12;
        stroke(new Path2D(`M${-70 + 11 * t} ${49 + 13 * t} L${-64 + 12 * t} ${35.5 + Math.sin(t * Math.PI) * 3}`), 'rgba(214,236,236,.5)', 0.35);
      }
      const iris = new Path2D('M-88 49 C-87 41 -85 32 -82 24 Q-81.4 20.6 -78.6 21.2 Q-77.2 22 -77.8 25 C-78.6 33 -78.6 41 -79 46Z');
      fill(iris, linear(-90, 0, -77, 0, [[0, '#8fc3bd'], [0.45, '#4c8584'], [0.75, '#2c4d50'], [1, '#1a1210']]));
      clipped(iris, () => {
        for (let i = 0; i < 40; i++) stroke(new Path2D(`M${-90 + rnd() * 11} 50 Q${-86 + rnd() * 7} 36 ${-82.6 + rnd() * 4} 21`), rnd() > 0.5 ? 'rgba(210,240,226,.32)' : 'rgba(8,30,34,.36)', 0.4);
      });
      stroke(new Path2D('M-79 46 C-78.6 41 -78.6 33 -77.8 25 Q-77.2 22 -78.6 21.2'), '#140b08', 1.3);
    });

    // Cristalino: cápsula, corteza en capas y núcleo.
    const shape = k => new Path2D(`M-57 ${-39 * k} C${-57 - 19 * k} ${-34 * k} ${-57 - 21 * k} ${-13 * k} ${-57 - 21 * k} 0 C${-57 - 21 * k} ${13 * k} ${-57 - 19 * k} ${34 * k} -57 ${39 * k} C${-57 + 23 * k} ${32 * k} ${-57 + 27 * k} ${13 * k} ${-57 + 27 * k} 0 C${-57 + 27 * k} ${-13 * k} ${-57 + 23 * k} ${-32 * k} -57 ${-39 * k}Z`);
    fill(shape(1), radial(-62, -14, 2, -55, 0, 42, [[0, 'rgba(232,252,248,.7)'], [0.4, 'rgba(168,222,224,.52)'], [0.8, 'rgba(96,176,190,.5)'], [1, 'rgba(190,242,244,.8)']]));
    for (const [k, alpha] of [[0.88, 0.3], [0.76, 0.26], [0.64, 0.24]]) stroke(shape(k), `rgba(230,250,244,${alpha})`, 0.6);
    fill(shape(0.52), 'rgba(248,232,178,.24)');
    stroke(shape(1), 'rgba(226,250,247,.95)', 1.1);
    stroke(new Path2D('M-73 -17 C-75.5 -10 -76 -4 -75.6 3'), 'rgba(255,255,255,.75)', 1.6);

    // Humor acuoso y córnea con sus dos caras; película lagrimal por delante.
    const chamber = new Path2D('M-98 -44 A57 57 0 0 0 -98 44 L-88 49 C-85 34 -80 24 -79 0 C-80 -24 -85 -34 -88 -49Z');
    fill(chamber, linear(-119, 0, -78, 0, [[0, 'rgba(120,200,225,.22)'], [1, 'rgba(90,160,190,.1)']]));
    const cornea = new Path2D('M-98 -44 A57 57 0 0 0 -98 44 L-92 41.5 A52.5 52.5 0 0 1 -92 -41.5Z');
    fill(cornea, linear(-120, 0, -92, 0, [[0, 'rgba(214,246,255,.72)'], [0.35, 'rgba(140,208,230,.42)'], [1, 'rgba(170,214,226,.5)']]));
    clipped(cornea, () => {
      for (let i = 1; i < 6; i++) { const p = new Path2D(); p.arc(-62 + i * 0.5, 0, 57 - i, Math.PI * 0.68, Math.PI * 1.32); stroke(p, 'rgba(240,252,255,.2)', 0.35); }
    });
    stroke(new Path2D('M-98 -44 A57 57 0 0 0 -98 44'), '#d8f6ff', 1);
    stroke(new Path2D('M-92 41.5 A52.5 52.5 0 0 1 -92 -41.5'), 'rgba(190,234,245,.7)', 0.6);
    stroke(new Path2D('M-112 -24 Q-116.6 -14 -117 -5'), 'rgba(255,255,255,.85)', 1.8);
  }

  // La anatomía no depende de la receta: se vuelve a pintar solo si cambia el tamaño.
  function drawAnatomy(ctx, canvas, transform) {
    const key = [canvas.width, canvas.height, ...transform].join();
    if (key !== cacheKey) {
      cache = cache || document.createElement('canvas');
      cache.width = canvas.width; cache.height = canvas.height;
      const g = cache.getContext('2d');
      g.setTransform(...transform);
      paintAnatomy(g);
      cacheKey = key;
    }
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(cache, 0, 0); ctx.restore();
  }

  // Abanico de un meridiano: lámina translúcida, rayos con halo y prolongación detrás de la retina.
  function drawFan(ctx, { path, fractions, color, focal, retina, unit }) {
    const top = path(1), bottom = path(-1), sheet = new Path2D();
    top.forEach(([x, y], i) => i ? sheet.lineTo(x, y) : sheet.moveTo(x, y));
    [...bottom].reverse().forEach(([x, y]) => sheet.lineTo(x, y));
    ctx.save();
    ctx.globalAlpha = 0.13; ctx.fillStyle = color; ctx.fill(sheet);
    ctx.lineCap = ctx.lineJoin = 'round'; ctx.strokeStyle = color;
    const lines = fractions.map(f => { const p = new Path2D(); path(f).forEach(([x, y], i) => i ? p.lineTo(x, y) : p.moveTo(x, y)); return p; });
    for (const [width, alpha] of [[6, 0.1], [3.4, 0.18], [1.5, 1]]) {
      ctx.lineWidth = width * unit; ctx.globalAlpha = alpha;
      lines.forEach(line => ctx.stroke(line));
    }
    if (focal > retina + 0.5) {
      ctx.setLineDash([3, 3]); ctx.lineWidth = 1.3 * unit; ctx.globalAlpha = 0.85;
      for (const f of fractions) { const end = path(f).at(-1); ctx.beginPath(); ctx.moveTo(...end); ctx.lineTo(focal, 0); ctx.stroke(); }
    }
    ctx.restore();
    return lines;
  }

  function drawFocus(ctx, x, y, color, size = 4) {
    const halo = ctx.createRadialGradient(x, y, 0, x, y, size * 3.6);
    halo.addColorStop(0, color); halo.addColorStop(1, 'transparent');
    ctx.save(); ctx.globalAlpha = 0.55; ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(x, y, size * 3.6, 0, TAU); ctx.fill(); ctx.restore();
    ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, size, 0, TAU); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, size * 0.42, 0, TAU); ctx.fill();
  }

  // Lo que ve el ojo: promedia copias de la cartilla corridas por la elipse de desenfoque.
  function drawPatientView(ctx, chart, rect, b1, b2) {
    const count = Math.abs(b1[0]) + Math.abs(b1[1]) + Math.abs(b2[0]) + Math.abs(b2[1]) < 0.002 ? 1 : 64;
    ctx.save();
    ctx.beginPath(); ctx.rect(rect.x, rect.y, rect.size, rect.size); ctx.clip();
    ctx.fillStyle = '#f7f5ee'; ctx.fillRect(rect.x, rect.y, rect.size, rect.size);
    for (let i = 0; i < count; i++) {
      const r = count === 1 ? 0 : Math.sqrt((i + 0.5) / count), a = i * 2.39996;
      const dx = b1[0] * r * Math.cos(a) + b2[0] * r * Math.sin(a), dy = b1[1] * r * Math.cos(a) + b2[1] * r * Math.sin(a);
      ctx.globalAlpha = 1 / (i + 1);
      ctx.drawImage(chart, rect.x + dx * rect.size, rect.y - dy * rect.size, rect.size, rect.size);
    }
    ctx.restore();
  }

  // Pulsos de luz: cada cuadro repone la imagen fija y corre los destellos sobre los rayos.
  let scenePulses = null, still = null, frame = 0, began = 0;
  function setPulses(ctx, canvas, transform, lines, unit) {
    still = still || document.createElement('canvas');
    still.width = canvas.width; still.height = canvas.height;
    still.getContext('2d').drawImage(canvas, 0, 0);
    scenePulses = { ctx, transform, lines, unit };
    wake();
  }
  function tick(time) {
    frame = 0;
    if (!scenePulses || !eye3d.moving2d()) return;
    const { ctx, transform, lines, unit } = scenePulses;
    began = began || time;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1; ctx.clearRect(0, 0, still.width, still.height); ctx.drawImage(still, 0, 0);
    ctx.setTransform(...transform);
    ctx.lineCap = 'round'; ctx.strokeStyle = '#fff'; ctx.setLineDash([9, 96]);
    lines.forEach((line, i) => {
      ctx.lineDashOffset = -(time - began) * 0.055 - i * 37;
      ctx.globalAlpha = 0.25; ctx.lineWidth = 4 * unit; ctx.stroke(line);
      ctx.globalAlpha = 0.9; ctx.lineWidth = 1.7 * unit; ctx.stroke(line);
    });
    ctx.restore();
    wake();
  }
  function wake() {
    if (!frame && scenePulses && eye3d.moving2d()) frame = requestAnimationFrame(tick);
  }

  return { setPulses, wake, drawAnatomy, drawFan, drawFocus, drawPatientView };
})();
