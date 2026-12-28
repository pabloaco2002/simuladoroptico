// Ojo en 3D (Three.js / WebGL2). Lee la receta de `state` y muestra el conoide de Sturm.
// Eje óptico = X (la luz avanza hacia +X). El ángulo TABO se mide mirando al paciente de frente:
// 0° apunta a +Z y 90° a +Y. Las distancias focales están exageradas para que se distingan.
const eye3d = (() => {
  const LENS_X = -0.7, CORNEA_X = -1.3, GLASS_X = -2.15, START_X = -3.4, RETINA_R = 1.07;
  const APERTURE = 0.3, CUT = Math.PI / 2, ORA = 122 * Math.PI / 180;
  const COLORS = { m1: '#45c8ff', m2: '#ff5f8d', cmd: '#ffd169' };
  const VIEWS = {
    side: { yaw: -30, pitch: 13, zoom: 1, target: [-0.75, 0, 0] },
    front: { yaw: -89, pitch: 2, zoom: 1.5, target: [-1.2, 0, 0] },
    retina: { yaw: -46, pitch: 9, zoom: 2.15, target: [0.72, 0, 0] }
  };
  const el = id => document.getElementById(id);
  const stage = el('eyeStage'), box = el('eye3dBox'), canvas = el('eye3dCanvas');
  const labels = el('eye3dLabels'), leaders = el('eye3dLeaders'), frame = el('eye3dInset');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  let T, renderer, scene, camera, inset, U, parts;
  let status = 'idle', wanted = true, onScreen = false, frameId = 0, last = 0, clock = 0;
  let playing = !calm.matches, showLabels = true, quality = 1, slow = 0, frames = 0, lensKey = '';
  const now = { p1: 0, p2: 0, axis: 0, mix: 0, fan1: 1, fan2: 1, both: 1, yaw: -70, pitch: 24, zoom: 0.8, tx: -0.75 };
  const goal = { ...now, yaw: VIEWS.side.yaw, pitch: VIEWS.side.pitch, zoom: 1 };

  // La potencia se comprime en los extremos para que ningún foco salga de la escena.
  const focusX = power => RETINA_R + (power < 0 ? -1.35 * Math.tanh(-power * 0.1 / 1.35) : 0.9 * Math.tanh(power * 0.1 / 0.9));
  const smooth = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
  const direction = deg => { const a = deg * Math.PI / 180; return new T.Vector3(0, Math.sin(a), Math.cos(a)); };

  const RAY_GLSL = `
    uniform float uF1, uF2, uP1, uP2, uMix;
    uniform vec3 uD1, uD2;
    vec2 focal() { return vec2(uF1, uF2); }
    vec2 atLens(vec2 e) { return e * (1.0 - vec2(uP1, uP2) * 0.012 * uMix) * 0.8; }
    float retinaX(vec2 e) {
      vec2 q = atLens(e) * (focal() - ${RETINA_R}) / (focal() - (${LENS_X}));
      return sqrt(max(${RETINA_R * RETINA_R} - dot(q, q), 0.3));
    }
    vec3 rayAt(vec2 e, float x) {
      vec2 c = atLens(e) / 0.8, l = c * 0.8, o;
      if (x < ${GLASS_X}) o = e;
      else if (x < ${CORNEA_X}) o = mix(e, c, (x - (${GLASS_X})) / ${CORNEA_X - GLASS_X});
      else if (x < ${LENS_X}) o = mix(c, l, (x - (${CORNEA_X})) / ${LENS_X - CORNEA_X});
      else o = l * (focal() - x) / (focal() - (${LENS_X}));
      return vec3(x, 0.0, 0.0) + uD1 * o.x + uD2 * o.y;
    }
    // Donde el haz se angosta los trazos se superponen: se atenúan para que el foco no se queme.
    float spreadAt(vec2 e, float x) {
      return x < ${LENS_X} ? 1.0 : clamp(length(rayAt(e, x).yz) / max(length(e), 0.001) / 0.8, 0.0, 1.0);
    }`;
  const OUTPUT = '\n#include <colorspace_fragment>\n'; // La directiva necesita su propia línea.

  function glow(vertexShader, fragmentShader, uniforms, extra = {}) {
    return new T.ShaderMaterial({ vertexShader, fragmentShader, uniforms, transparent: true, depthWrite: false,
      blending: T.AdditiveBlending, side: T.DoubleSide, ...extra });
  }

  function gridGeometry(rows, cols, vertex, attributes) {
    const geometry = new T.BufferGeometry(), index = [];
    const data = Object.fromEntries(Object.entries(attributes).map(([name, size]) => [name, { size, values: [] }]));
    for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) {
      const v = vertex(i / rows, j / cols);
      for (const name in data) data[name].values.push(...v[name]);
      if (i < rows && j < cols) {
        const a = i * (cols + 1) + j, b = a + cols + 1;
        index.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    for (const name in data) geometry.setAttribute(name, new T.Float32BufferAttribute(data[name].values, data[name].size));
    geometry.setIndex(index);
    return geometry;
  }

  function add(geometry, material, order = 0, parent = scene) {
    const mesh = new T.Mesh(geometry, material);
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    parent.add(mesh);
    return mesh;
  }

  function paint(size, draw, height = size) {
    const c = document.createElement('canvas');
    c.width = size; c.height = height;
    draw(c.getContext('2d'), size, height);
    const texture = new T.CanvasTexture(c);
    texture.colorSpace = T.SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
  }

  // Azar con semilla: las texturas salen iguales en cada visita.
  function seeded(seed) {
    return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  }

  // --- TEXTURAS ---
  // Proyección azimutal: el centro es la fóvea y el borde, la ora serrata (122°).
  function fundusTexture() {
    return paint(2048, (g, s) => {
      const rnd = seeded(7), c = s / 2, disc = { x: c - s * 0.085, y: c - s * 0.008 };
      const base = g.createRadialGradient(c, c, 10, c, c, c);
      base.addColorStop(0, '#c65a30'); base.addColorStop(0.3, '#c9562f'); base.addColorStop(0.7, '#a8412a'); base.addColorStop(1, '#6d2a20');
      g.fillStyle = base; g.fillRect(0, 0, s, s);
      // Coroides que se trasluce: trama de vasos anchos y difusos.
      g.lineCap = 'round';
      for (let i = 0; i < 900; i++) {
        let a = rnd() * 7, d = Math.sqrt(rnd()) * c, x = c + Math.cos(a) * d, y = c + Math.sin(a) * d;
        a += (rnd() - 0.5) * 1.4;
        g.strokeStyle = rnd() > 0.45 ? `rgba(240,130,70,${0.03 + rnd() * 0.07})` : `rgba(70,12,10,${0.03 + rnd() * 0.07})`;
        g.lineWidth = 4 + rnd() * 9; g.beginPath(); g.moveTo(x, y);
        for (let k = 0; k < 6; k++) { a += (rnd() - 0.5) * 0.9; x += Math.cos(a) * 22; y += Math.sin(a) * 22; g.lineTo(x, y); }
        g.stroke();
      }
      for (let i = 0; i < 9000; i++) {
        g.fillStyle = `rgba(${rnd() > 0.5 ? '255,180,120' : '70,14,8'},${rnd() * 0.09})`;
        g.fillRect(rnd() * s, rnd() * s, 1 + rnd() * 3, 1 + rnd() * 3);
      }
      const macula = g.createRadialGradient(c, c, 0, c, c, s * 0.04);
      macula.addColorStop(0, 'rgba(60,10,6,.85)'); macula.addColorStop(0.25, 'rgba(84,20,10,.6)'); macula.addColorStop(1, 'rgba(110,30,16,0)');
      g.fillStyle = macula; g.fillRect(0, 0, s, s);

      // Los vasos nacen en la papila; los temporales forman las arcadas alrededor de la mácula.
      function vessel(x, y, angle, width, depth, vein, bend) {
        const points = [[x, y, width]], steps = 34 + rnd() * 16;
        for (let i = 0; i < steps && width > 0.7; i++) {
          angle += (rnd() - 0.5) * 0.24 + bend(x, y, angle);
          x += Math.cos(angle) * 15; y += Math.sin(angle) * 15; width *= 0.972;
          points.push([x, y, width]);
          if (depth && i > 2 && rnd() < 0.17) vessel(x, y, angle + (rnd() > 0.5 ? 0.7 : -0.7), width * 0.62, depth - 1, vein, () => 0);
        }
        const trace = (color, k, dx) => {
          g.strokeStyle = color;
          for (let i = 1; i < points.length; i++) {
            const [ax, ay] = points[i - 1], [bx, by, w] = points[i];
            g.lineWidth = Math.max(0.5, w * k); g.beginPath(); g.moveTo(ax + dx, ay + dx); g.lineTo(bx + dx, by + dx); g.stroke();
          }
        };
        trace('rgba(50,8,6,.22)', 1.7, 2);
        trace(vein ? '#5e1211' : '#97261b', 1, 0);
        // Reflejo central de la columna de sangre.
        trace(vein ? 'rgba(170,70,60,.3)' : 'rgba(255,160,120,.5)', 0.28, -0.4);
      }
      const arcade = sign => (x, y, angle) => {
        const aim = x < c - s * 0.02 ? sign * 0.85 : x < c + s * 0.09 ? sign * 0.12 : -sign * 0.1;
        return (aim - angle) * 0.11;
      };
      for (const vein of [true, false]) {
        const shift = vein ? 0 : 0.2, thick = vein ? 9 : 6.5;
        for (const sign of [-1, 1]) {
          vessel(disc.x, disc.y, sign * (1.45 - shift), thick, 3, vein, arcade(sign));
          vessel(disc.x, disc.y, sign * (2.15 + shift), thick * 0.85, 3, vein, () => 0);
          vessel(disc.x, disc.y, sign * (2.8 - shift), thick * 0.5, 2, vein, () => 0);
          vessel(disc.x, disc.y, sign * (0.42 + shift), thick * 0.28, 1, vein, () => sign * 0.01);
        }
      }
      const r = s * 0.019;
      const head = g.createRadialGradient(disc.x, disc.y, 1, disc.x, disc.y, r * 1.35);
      head.addColorStop(0, 'rgba(255,246,222,.95)'); head.addColorStop(0.35, 'rgba(255,226,176,.85)'); head.addColorStop(0.72, 'rgba(240,170,112,.75)'); head.addColorStop(1, 'rgba(200,90,50,0)');
      g.fillStyle = head; g.beginPath(); g.arc(disc.x, disc.y, r * 1.35, 0, 7); g.fill();
      // Ora serrata: borde festoneado hacia el cuerpo ciliar.
      g.fillStyle = '#33160f'; g.beginPath(); g.arc(c, c, c * 1.5, 0, 7);
      for (let i = 720; i >= 0; i--) {
        const a = i / 720 * Math.PI * 2, d = c * (0.975 - 0.025 * Math.abs(Math.sin(a * 24)));
        g.lineTo(c + Math.cos(a) * d, c + Math.sin(a) * d);
      }
      g.fill('evenodd');
    });
  }

  // u = vuelta completa alrededor del eje; v = del polo posterior (0) al limbo (1).
  function scleraTexture() {
    const texture = paint(2048, (g, w, h) => {
      const rnd = seeded(33), base = g.createLinearGradient(0, 0, 0, h);
      base.addColorStop(0, '#8d9896'); base.addColorStop(0.035, '#cfc9c0'); base.addColorStop(0.09, '#ebe2d8'); base.addColorStop(0.4, '#eee6da'); base.addColorStop(1, '#e2d3bf');
      g.fillStyle = base; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 1600; i++) {
        g.fillStyle = `rgba(${rnd() > 0.5 ? '255,250,240' : '190,140,120'},${rnd() * 0.06})`;
        g.beginPath(); g.ellipse(rnd() * w, rnd() * h, 6 + rnd() * 40, 3 + rnd() * 12, rnd() * 3, 0, 7); g.fill();
      }
      g.lineCap = 'round';
      function vein(x, y, angle, width, depth, alpha) {
        for (let i = 0; i < 46 && width > 0.35; i++) {
          angle += (rnd() - 0.5) * 0.75 + (Math.PI / 2 * Math.sign(Math.sin(angle)) - angle) * 0.05;
          const nx = x + Math.cos(angle) * 11, ny = y + Math.sin(angle) * 9;
          g.strokeStyle = `rgba(${168 + rnd() * 24 | 0},${48 + rnd() * 20 | 0},44,${alpha})`; g.lineWidth = width;
          for (const off of [-w, 0, w]) { g.beginPath(); g.moveTo(x + off, y); g.lineTo(nx + off, ny); g.stroke(); }
          x = nx; y = ny; width *= 0.975;
          if (depth && rnd() < 0.13) vein(x, y, angle + (rnd() - 0.5) * 1.8, width * 0.6, depth - 1, alpha * 0.85);
        }
      }
      // Los vasos conjuntivales llegan desde atrás y se afinan hacia el limbo.
      for (let i = 0; i < 46; i++) vein(rnd() * w, h * (0.3 + rnd() * 0.3), -Math.PI / 2 + (rnd() - 0.5) * 0.8, 1 + rnd() * 2.1, 3, 0.16 + rnd() * 0.26);
      for (let i = 0; i < 240; i++) vein(rnd() * w, h * (0.05 + rnd() * 0.03), -Math.PI / 2 + (rnd() - 0.5) * 1.6, 0.6 + rnd() * 0.5, 0, 0.13);
    }, 1024);
    texture.wrapS = T.RepeatWrapping;
    return texture;
  }

  // Pared del globo cortada: fibras de la esclera, vasos de la coroides y capas de la retina.
  function wallTexture() {
    return paint(2048, (g, s) => {
      const rnd = seeded(51), c = s / 2, unit = s / 2.48;
      const ring = (r0, r1, color) => { g.strokeStyle = color; g.lineWidth = (r1 - r0) * unit; g.beginPath(); g.arc(c, c, (r0 + r1) / 2 * unit, 0, 7); g.stroke(); };
      ring(1.11, 1.24, '#e9ddcb');
      for (let i = 0; i < 2600; i++) {
        const a = rnd() * 7, r = 1.118 + rnd() * 0.082;
        g.strokeStyle = rnd() > 0.5 ? `rgba(255,252,244,${0.1 + rnd() * 0.3})` : `rgba(168,136,112,${0.08 + rnd() * 0.24})`;
        g.lineWidth = 0.6 + rnd() * 1.8;
        g.beginPath(); g.arc(c + (rnd() - 0.5) * 5, c + (rnd() - 0.5) * 5, r * unit, a, a + 0.05 + rnd() * 0.16); g.stroke();
      }
      ring(1.088, 1.117, '#4a1614');
      for (let i = 0; i < 900; i++) {
        const a = rnd() * 7, r = (1.094 + rnd() * 0.017) * unit;
        g.fillStyle = rnd() > 0.4 ? '#8d2620' : '#2c0c0c';
        g.beginPath(); g.ellipse(c + Math.cos(a) * r, c + Math.sin(a) * r, 2 + rnd() * 6, 1.5 + rnd() * 2.5, a + Math.PI / 2, 0, 7); g.fill();
      }
      ring(1.084, 1.09, '#1d0d0b');
      ring(1.04, 1.085, '#e2a27c');
      ring(1.074, 1.078, '#b96a52'); ring(1.066, 1.069, '#f3c6a4'); ring(1.058, 1.0605, '#b9684f');
      for (let i = 0; i < 2600; i++) {
        const a = rnd() * 7, r0 = 1.058 * unit, r1 = 1.084 * unit;
        g.strokeStyle = `rgba(${rnd() > 0.5 ? '255,214,180' : '150,70,52'},.2)`; g.lineWidth = 1;
        g.beginPath(); g.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0); g.lineTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1); g.stroke();
      }
    });
  }

  // Músculo con el tendón blanco en la inserción (v = 0).
  function muscleTexture() {
    return paint(512, (g, s) => {
      const rnd = seeded(77), base = g.createLinearGradient(0, s, 0, 0);
      base.addColorStop(0, '#e6d8c8'); base.addColorStop(0.16, '#d9bfae'); base.addColorStop(0.34, '#a4483c'); base.addColorStop(1, '#7c2a25');
      g.fillStyle = base; g.fillRect(0, 0, s, s);
      for (let i = 0; i < 900; i++) {
        const x = rnd() * s, y = rnd() * s;
        g.strokeStyle = rnd() > 0.5 ? `rgba(255,190,170,${rnd() * 0.22})` : `rgba(50,8,8,${rnd() * 0.3})`;
        g.lineWidth = 0.6 + rnd() * 2; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 8, y + 60 + rnd() * 160); g.stroke();
      }
      const tendon = g.createLinearGradient(0, s, 0, s * 0.66);
      tendon.addColorStop(0, 'rgba(236,226,214,1)'); tendon.addColorStop(0.45, 'rgba(230,214,200,.85)'); tendon.addColorStop(1, 'rgba(220,190,176,0)');
      g.fillStyle = tendon; g.fillRect(0, s * 0.6, s, s * 0.4);
    });
  }

  function irisTexture() {
    return paint(2048, (g, s) => {
      const rnd = seeded(21), c = s / 2, tau = Math.PI * 2, collarette = a => 0.63 + 0.018 * Math.sin(a * 9 + 1) + 0.014 * Math.sin(a * 23) + 0.01 * Math.sin(a * 41 + 2);
      g.fillStyle = '#16262c'; g.fillRect(0, 0, s, s);
      g.translate(c, c); g.lineCap = 'round';
      const polar = (a, r) => [Math.cos(a) * r * c, Math.sin(a) * r * c];
      const base = g.createRadialGradient(0, 0, c * 0.46, 0, 0, c);
      base.addColorStop(0, '#6b4a28'); base.addColorStop(0.22, '#6d6a4a'); base.addColorStop(0.42, '#47696b'); base.addColorStop(0.8, '#33555f'); base.addColorStop(1, '#13262d');
      g.fillStyle = base; g.beginPath(); g.arc(0, 0, c, 0, 7); g.fill();
      // Estroma: fibras radiales onduladas en capas, de las profundas a las superficiales.
      function fibre(a, r0, r1, color, width, sway) {
        g.strokeStyle = color; g.lineWidth = width; g.beginPath(); g.moveTo(...polar(a, r0));
        const phase = rnd() * 7, turns = 1 + rnd() * 2;
        for (let i = 1; i <= 9; i++) g.lineTo(...polar(a + Math.sin(phase + i / 9 * turns * 3) * sway, r0 + (r1 - r0) * i / 9));
        g.stroke();
      }
      for (let i = 0; i < 2600; i++) {
        const a = rnd() * tau, edge = collarette(a), t = rnd();
        fibre(a, edge - 0.02, edge + 0.08 + rnd() * 0.3, t < 0.5 ? `rgba(12,28,34,${0.12 + rnd() * 0.3})` : `hsla(${190 + rnd() * 20},${16 + rnd() * 20}%,${46 + rnd() * 30}%,${0.1 + rnd() * 0.28})`, 1 + rnd() * 3.4, 0.012);
      }
      for (let i = 0; i < 1500; i++) {
        const a = rnd() * tau, edge = collarette(a);
        fibre(a, 0.47, edge + rnd() * 0.02, rnd() < 0.45 ? `rgba(40,22,10,${0.15 + rnd() * 0.3})` : `hsla(${32 + rnd() * 16},${36 + rnd() * 26}%,${40 + rnd() * 28}%,${0.12 + rnd() * 0.3})`, 1 + rnd() * 2.4, 0.006);
      }
      // Criptas de Fuchs: huecos romboidales junto al collarete.
      for (let i = 0; i < 74; i++) {
        const a = rnd() * tau, r = collarette(a) + 0.015 + rnd() * rnd() * 0.24, len = 0.02 + rnd() * 0.04, wide = 0.012 + rnd() * 0.022;
        const [p, q, m, n] = [polar(a, r - len), polar(a, r + len), polar(a - wide, r), polar(a + wide, r)];
        g.beginPath(); g.moveTo(...p); g.quadraticCurveTo(...m, ...q); g.quadraticCurveTo(...n, ...p);
        g.fillStyle = `rgba(8,18,22,${0.3 + rnd() * 0.35})`; g.fill();
        g.strokeStyle = 'rgba(190,214,210,.2)'; g.lineWidth = 2; g.stroke();
      }
      // Collarete en relieve y surcos de contracción.
      for (const [off, color, width] of [[0.008, 'rgba(10,16,18,.45)', 9], [0, 'rgba(206,190,146,.5)', 6]]) {
        g.strokeStyle = color; g.lineWidth = width; g.beginPath();
        for (let i = 0; i <= 720; i++) { const a = i / 720 * tau; g.lineTo(...polar(a, collarette(a) + off)); }
        g.stroke();
      }
      for (const r of [0.76, 0.83, 0.885]) for (let i = 0; i < 16; i++) {
        const a = rnd() * tau;
        g.strokeStyle = `rgba(8,22,28,${0.1 + rnd() * 0.16})`; g.lineWidth = 4 + rnd() * 5;
        g.beginPath(); g.arc(0, 0, (r + (rnd() - 0.5) * 0.02) * c, a, a + 0.2 + rnd() * 0.6); g.stroke();
      }
      for (let i = 0; i < 26; i++) { // Pecas de pigmento.
        const [x, y] = polar(rnd() * tau, 0.6 + rnd() * 0.32), size = 3 + rnd() * 10;
        g.fillStyle = `rgba(92,54,22,${0.25 + rnd() * 0.35})`; g.beginPath(); g.ellipse(x, y, size, size * 0.7, rnd() * 3, 0, 7); g.fill();
      }
      // Ribete pigmentado de la pupila y anillo limbar.
      for (let i = 0; i < 150; i++) {
        const [x, y] = polar(i / 150 * tau, 0.468 + rnd() * 0.006);
        g.fillStyle = '#120a06'; g.beginPath(); g.arc(x, y, 11 + rnd() * 6, 0, 7); g.fill();
      }
      const ring = g.createRadialGradient(0, 0, c * 0.8, 0, 0, c);
      ring.addColorStop(0, 'rgba(6,16,20,0)'); ring.addColorStop(0.6, 'rgba(6,16,20,.45)'); ring.addColorStop(1, 'rgba(4,10,13,.96)');
      g.fillStyle = ring; g.beginPath(); g.arc(0, 0, c, 0, 7); g.fill();
    });
  }

  const CHARTS = {
    letters: (g, s) => {
      g.fillStyle = '#f7f5ee'; g.fillRect(0, 0, s, s);
      g.fillStyle = '#101418'; g.textAlign = 'center'; g.textBaseline = 'middle';
      [['E', 0.3, 0.21], ['F P', 0.17, 0.46], ['T O Z', 0.115, 0.64], ['L P E D', 0.08, 0.78], ['P E C F D', 0.052, 0.89]].forEach(([text, size, y]) => {
        g.font = `700 ${size * s}px Arial, sans-serif`; g.fillText(text, s / 2, y * s);
      });
    },
    dial: (g, s) => {
      g.fillStyle = '#f7f5ee'; g.fillRect(0, 0, s, s);
      g.translate(s / 2, s / 2); g.strokeStyle = '#101418'; g.lineWidth = s * 0.007;
      for (let deg = 0; deg < 360; deg += 30) {
        g.save(); g.rotate(deg * Math.PI / 180);
        for (const off of [-0.022, 0, 0.022]) { g.beginPath(); g.moveTo(s * 0.12, off * s); g.lineTo(s * 0.43, off * s); g.stroke(); }
        g.restore();
      }
    }
  };

  let chart = 'letters';
  const chartCanvas = name => {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    CHARTS[name](c.getContext('2d'), 512);
    return c;
  };
  const flatCharts = {};
  // Desenfoque de cada meridiano; el eje TABO se ve espejado respecto de quien examina.
  function patientBlur(p1, p2, axis) {
    const size = power => Math.min(0.24, Math.abs(power) * 0.0115), rad = axis * Math.PI / 180, b1 = size(p1), b2 = size(p2);
    return [[-Math.cos(rad) * b1, Math.sin(rad) * b1], [Math.sin(rad) * b2, Math.cos(rad) * b2]];
  }
  function drawPatientView(ctx, surface) {
    const view = frame.getBoundingClientRect(), home = surface.getBoundingClientRect();
    if (!view.width || getComputedStyle(frame).visibility === 'hidden') return;
    const opt = calculateOptics(), rest = state.lensActive ? 0 : 1;
    flatCharts[chart] = flatCharts[chart] || chartCanvas(chart);
    corte2d.drawPatientView(ctx, flatCharts[chart], { x: view.left - home.left, y: view.top - home.top, size: view.width }, ...patientBlur(opt.p1 * rest, opt.p2 * rest, state.axis));
  }

  // --- MATERIALES ---
  function glass(color, { rim = 1, base = 0.05, power = 2.5, shine = 0 } = {}) {
    return new T.ShaderMaterial({
      transparent: true, depthWrite: false, side: T.DoubleSide,
      uniforms: { uColor: { value: new T.Color(color) }, uRim: { value: rim }, uBase: { value: base }, uPower: { value: power }, uShine: { value: shine }, uOpacity: { value: 1 } },
      vertexShader: `varying vec3 vN, vP;
        void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vP = mv.xyz; vN = normalMatrix * normal; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uColor; uniform float uRim, uBase, uPower, uShine, uOpacity; varying vec3 vN, vP;
        void main() {
          vec3 V = normalize(-vP), N = normalize(vN);
          if (dot(N, V) < 0.0) N = -N;
          float rim = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), uPower);
          vec3 R = reflect(-V, N);
          // Reflejo de una ventana de estudio y de un contraluz.
          vec2 w = R.xy / max(R.z + 1.0, 0.15) - vec2(-0.34, 0.42);
          float win = smoothstep(0.17, 0.13, abs(w.x)) * smoothstep(0.24, 0.19, abs(w.y)) * smoothstep(0.004, 0.016, abs(w.x)) * smoothstep(0.004, 0.016, abs(w.y));
          float spark = pow(max(dot(R, normalize(vec3(0.6, 0.35, 0.7))), 0.0), 90.0);
          vec3 color = mix(uColor, vec3(0.86, 0.97, 1.0), rim * 0.6) + vec3(win * 0.7 + spark) * uShine;
          gl_FragColor = vec4(color, clamp(uBase + rim * uRim + (win * 0.6 + spark) * uShine, 0.0, 1.0) * uOpacity);
          ${OUTPUT}
        }`
    });
  }

  // --- ESTUDIO: luces, reflejos y sombras ---
  function buildStudio() {
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    const room = new T.Scene();
    const panel = (color, power, size, at) => {
      const mesh = new T.Mesh(new T.PlaneGeometry(...size), new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(power), side: T.DoubleSide }));
      mesh.position.set(...at); mesh.lookAt(0, 0, 0); room.add(mesh);
    };
    room.add(new T.Mesh(new T.SphereGeometry(12, 32, 16), new T.MeshBasicMaterial({ color: '#1a2530', side: T.BackSide })));
    panel('#fff3e2', 9, [5, 4], [-5, 6, 5]);
    panel('#dbeaff', 3, [3, 7], [-8, 1, -3]);
    panel('#cfe2ff', 5, [6, 2], [5, 5, -5]);
    panel('#ffd9bd', 1.4, [8, 3], [2, -6, 5]);
    const maker = new T.PMREMGenerator(renderer);
    scene.environment = maker.fromScene(room, 0.03).texture;
    scene.environmentIntensity = 0.62;
    maker.dispose();

    scene.add(new T.HemisphereLight('#dfeaf5', '#3a2420', 0.45));
    const key = new T.DirectionalLight('#fff0dc', 2.5);
    key.position.set(-2.2, 3.4, 4.6);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -2.2, right: 2.2, top: 2.2, bottom: -2.2, near: 1, far: 12 });
    key.shadow.bias = -0.0006; key.shadow.normalBias = 0.02; key.shadow.radius = 5;
    const rim = new T.DirectionalLight('#8fc4ff', 1.1);
    rim.position.set(4, 2.5, -4);
    // El contraluz también proyecta sombra; si no, atravesaría la pared del ojo.
    rim.castShadow = true;
    rim.shadow.mapSize.set(1024, 1024);
    Object.assign(rim.shadow.camera, { left: -2.2, right: 2.2, top: 2.2, bottom: -2.2, near: 1, far: 12 });
    rim.shadow.bias = -0.001; rim.shadow.normalBias = 0.03;
    scene.add(key, rim, new T.PointLight('#ffd9b0', 0.12, 1.1, 1.6));
    // La anatomía no se mueve: las sombras se calculan una sola vez.
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
  }

  // --- ANATOMÍA ---
  function buildAnatomy() {
    const tau = 2 * Math.PI;
    const shell = (radius, from, to, start = CUT, sweep = tau - 2 * CUT) => gridGeometry(80, 96, (i, j) => {
      const a = from + (to - from) * i, psi = start + sweep * j;
      const n = [Math.cos(a), Math.sin(a) * Math.sin(psi), Math.sin(a) * Math.cos(psi)];
      const outer = radius > 1.15, r = a / ORA / 2;
      return { position: n.map(v => v * radius), normal: n, uv: outer ? [psi / tau, a / to] : [0.5 + r * Math.cos(psi), 0.5 + r * Math.sin(psi)] };
    }, { position: 3, normal: 3, uv: 2 });
    const limbus = 151 * Math.PI / 180, ora = ORA;
    const solid = (color, roughness = 0.6, extra = {}) => new T.MeshStandardMaterial({ color, roughness, side: T.DoubleSide, ...extra });
    // Tejido húmedo: una película brillante sobre una base mate.
    const wet = (color, roughness, extra = {}) => new T.MeshPhysicalMaterial({ color, roughness, clearcoat: 0.55, clearcoatRoughness: 0.22, side: T.DoubleSide, ...extra });
    const shaded = (mesh, cast = true) => { mesh.castShadow = cast; mesh.receiveShadow = true; return mesh; };

    const fundus = fundusTexture(), white = scleraTexture();
    const outside = extra => wet('#ffffff', 0.5, { map: white, bumpMap: white, bumpScale: 0.6, ...extra });
    const retina = extra => wet('#978886', 0.62, { map: fundus, emissive: '#ffffff', emissiveMap: fundus, emissiveIntensity: 0.1, clearcoat: 0.12, clearcoatRoughness: 0.5, ...extra });
    shaded(add(shell(1.2, 0, limbus), outside()));
    shaded(add(shell(1.1, ora, 146 * Math.PI / 180), solid('#2f1611', 0.75)));
    const back = shaded(add(shell(RETINA_R + 0.005, 0, ora), retina()), false);
    // De frente el ojo se cierra: el corte solo hace falta de perfil.
    const lid = [
      add(shell(1.2, 0, limbus, -CUT, 2 * CUT), outside({ transparent: true })),
      add(shell(RETINA_R + 0.005, 0, ora, -CUT, 2 * CUT), retina({ transparent: true }))
    ];

    // Caras del corte con esclera, coroides y retina a la vista.
    const wall = wallTexture();
    for (const psi of [CUT, tau - CUT]) for (const [outer, inner, end] of [[1.2, 1.086, limbus], [1.086, RETINA_R - 0.01, ora]]) {
      const shape = new T.Shape();
      shape.absarc(0, 0, outer, 0, end, false);
      shape.absarc(0, 0, inner, end, 0, true);
      const geometry = new T.ShapeGeometry(shape, 96), at = geometry.attributes.position;
      for (let k = 0; k < at.count; k++) geometry.attributes.uv.setXY(k, 0.5 + at.getX(k) / 2.48, 0.5 + at.getY(k) / 2.48);
      shaded(add(geometry, wet('#ffffff', 0.55, { map: wall, bumpMap: wall, bumpScale: 0.8, clearcoat: 0.35 })), false).rotation.x = Math.PI / 2 - psi;
    }

    // Músculos rectos superior, medial e inferior: tendón en la esclera y vientre hacia atrás.
    const fibres = muscleTexture();
    for (const psi of [CUT + 0.28, Math.PI, tau - CUT - 0.28]) {
      const up = [Math.sin(psi), Math.cos(psi)], side = [Math.cos(psi), -Math.sin(psi)], leave = 1.13;
      shaded(add(gridGeometry(70, 28, (i, j) => {
        const reach = i * 1.95, a = 2.13 - Math.min(reach, 2.13 - leave) / 1.0, extra = Math.max(0, reach - (2.13 - leave));
        const belly = Math.min(1, i * 2.4), start = Math.min(1, i * 9), closed = i > 0.985 ? 0 : 1, t = j * tau;
        const thick = (0.006 + 0.012 * start + 0.055 * belly) * closed, wide = (0.15 + 0.05 * start + 0.035 * Math.sin(i * Math.PI)) * closed;
        const lift = 1.194 + thick * (0.6 + Math.sin(t)) + 0.006 * start;
        const x = Math.cos(a) * lift + extra * Math.sin(a), y = Math.sin(a) * lift - extra * Math.cos(a), z = Math.cos(t) * wide;
        return { position: [x, y * up[0] + z * side[0], y * up[1] + z * side[1]], uv: [j * 2 % 1, i] };
      }, { position: 3, uv: 2 }), wet('#ffffff', 0.55, { map: fibres, bumpMap: fibres, bumpScale: 0.5, clearcoat: 0.3 }))).geometry.computeVertexNormals();
    }

    // Cuerpo ciliar con sus procesos y zónula.
    shaded(add(gridGeometry(24, 420, (i, j) => {
      const psi = CUT + (2 * Math.PI - 2 * CUT) * j, a = i * 2 * Math.PI;
      const fold = 1 + 0.35 * Math.max(0, -Math.cos(a)) * Math.sin(psi * 70);
      const r = 0.7 + Math.cos(a) * 0.13 * fold;
      return { position: [-0.76 + Math.sin(a) * 0.12, r * Math.sin(psi), r * Math.cos(psi)] };
    }, { position: 3 }), wet('#6e3a2e', 0.55))).geometry.computeVertexNormals();
    const threads = [];
    for (let psi = CUT; psi < 2 * Math.PI - CUT; psi += 0.045) for (const dx of [-0.07, 0.07]) {
      const s = Math.sin(psi), c = Math.cos(psi);
      threads.push(LENS_X + dx, 0.41 * s, 0.41 * c, -0.76 + dx, 0.59 * s, 0.59 * c);
    }
    const zonule = new T.LineSegments(new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(threads, 3)),
      new T.LineBasicMaterial({ color: '#cfe9e6', transparent: true, opacity: 0.28 }));
    scene.add(zonule);

    // Iris completo: de frente se ve la pupila; de perfil, su espesor.
    const stroma = irisTexture();
    shaded(add(gridGeometry(40, 384, (i, j) => {
      const r = 0.29 + 0.33 * i, a = j * 2 * Math.PI;
      const relief = 0.02 * Math.exp(-Math.pow((r - 0.4) * 22, 2)) + 0.003 * Math.sin(a * 64) * Math.sin(i * Math.PI);
      return { position: [-1.0 + 0.06 * i - relief, r * Math.sin(a), r * Math.cos(a)], uv: [0.5 + r / 1.26 * Math.cos(a), 0.5 + r / 1.26 * Math.sin(a)] };
    }, { position: 3, uv: 2 }), solid('#ffffff', 0.62, { map: stroma, bumpMap: stroma, bumpScale: 2.2 }))).geometry.computeVertexNormals();

    // Nervio óptico, del lado nasal.
    const path = new T.CatmullRomCurve3([[1.08, 0.03, -0.38], [1.35, 0, -0.5], [1.62, -0.07, -0.68], [1.85, -0.1, -0.92]].map(p => new T.Vector3(...p)));
    shaded(add(new T.TubeGeometry(path, 40, 0.135, 32), wet('#e4d6c1', 0.55, { bumpMap: fibres, bumpScale: 1.5 })));
    const stump = add(new T.CircleGeometry(0.133, 24), solid('#f0bd7e', 0.7));
    stump.position.copy(path.getPoint(1));
    stump.lookAt(path.getPoint(1).add(path.getTangent(1)));

    // Medios transparentes.
    const cap = new T.SphereGeometry(0.68, 64, 32, 0, Math.PI * 2, 0, Math.asin(0.58 / 0.68));
    const cornea = add(cap, glass('#7fd4ee', { rim: 0.85, base: 0.035, power: 2.2, shine: 1 }), 20);
    cornea.rotation.z = Math.PI / 2;
    cornea.position.x = -0.695;
    const inner = add(cap, glass('#5fb8d8', { rim: 0.4, base: 0.01, power: 3 }), 19);
    inner.rotation.z = Math.PI / 2; inner.scale.setScalar(0.94); inner.position.x = -0.695;
    const ball = new T.SphereGeometry(1, 64, 40);
    const lens = add(ball, glass('#8fe6dc', { rim: 0.75, base: 0.1, power: 1.9, shine: 0.3 }), 8);
    lens.position.x = LENS_X; lens.scale.set(0.2, 0.42, 0.42);
    const nucleus = add(ball, glass('#d6f6d8', { rim: 0.22, base: 0.03, power: 1.6 }), 7);
    nucleus.position.x = LENS_X + 0.01; nucleus.scale.set(0.12, 0.27, 0.27);
    return { lid, back, media: [inner, lens, nucleus] };
  }

  // --- LUZ ---
  function buildLight() {
    const strands = [];
    for (const s of [-1, -0.62, 0.62, 1]) strands.push([s, 0, 0, 0], [0, s, 1, 0]);
    for (const s of [-1, 1]) strands.push([s, 0, 0, 1], [0, s, 1, 1]);
    for (let i = 0; i < 24; i++) if (i % 6) strands.push([Math.cos(i * Math.PI / 12), Math.sin(i * Math.PI / 12), 2, 0]);
    const steps = 110, attr = { position: [], aRay: [], aSide: [] }, index = [];
    strands.forEach(([u, v, kind, ghost], n) => {
      for (let i = 0; i <= steps; i++) for (const side of [-1, 1]) {
        attr.position.push(i / steps, n, 0);
        attr.aRay.push(u * APERTURE, v * APERTURE, kind, ghost);
        attr.aSide.push(side);
        if (i < steps && side === 1) { const a = attr.aSide.length - 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
    });
    const rays = new T.BufferGeometry();
    rays.setAttribute('position', new T.Float32BufferAttribute(attr.position, 3));
    rays.setAttribute('aRay', new T.Float32BufferAttribute(attr.aRay, 4));
    rays.setAttribute('aSide', new T.Float32BufferAttribute(attr.aSide, 1));
    rays.setIndex(index);
    const RIBBON = `
      uniform vec2 uView;
      vec4 ribbon(vec3 a, vec3 b, float side, float width) {
        vec4 A = projectionMatrix * modelViewMatrix * vec4(a, 1.0), B = projectionMatrix * modelViewMatrix * vec4(b, 1.0);
        vec2 d = (B.xy / B.w - A.xy / A.w) * uView;
        d = length(d) > 1e-5 ? normalize(d) : vec2(1.0, 0.0);
        A.xy += vec2(-d.y, d.x) * side * width / uView * 2.0 * A.w;
        return A;
      }`;
    add(rays, glow(`${RAY_GLSL}${RIBBON}
      attribute vec4 aRay; attribute float aSide;
      varying float vSide, vS, vKind, vGhost, vSeed, vDim;
      void main() {
        vec2 e = aRay.xy; float end = retinaX(e), from = ${START_X.toFixed(2)}, to = end;
        if (aRay.w > 0.5) { from = end; to = max(end + 0.001, aRay.z < 0.5 ? uF1 : uF2); }
        float s = position.x, x = mix(from, to, s);
        vSide = aSide; vS = aRay.w > 0.5 ? s * (to - from) * 9.0 : (x - from) / 4.47; vKind = aRay.z; vGhost = aRay.w; vSeed = fract(position.y * 0.618);
        vDim = aRay.w > 0.5 ? 1.0 : spreadAt(e, x);
        gl_Position = ribbon(rayAt(e, x), rayAt(e, x + 0.004), aSide, (aRay.z > 1.5 ? 2.0 : 4.0) * mix(0.5, 1.0, vDim));
      }`, `
      uniform float uTime, uFan1, uFan2, uBoth, uFace; uniform vec3 uC1, uC2;
      varying float vSide, vS, vKind, vGhost, vSeed, vDim;
      void main() {
        float core = exp(-vSide * vSide * 9.0), halo = exp(-vSide * vSide * 2.2) * 0.35;
        vec3 color = vKind < 0.5 ? uC1 : vKind < 1.5 ? uC2 : vec3(0.55, 0.8, 0.95);
        float show = vKind < 0.5 ? uFan1 : vKind < 1.5 ? uFan2 : uBoth * 0.26 * (1.0 - uFace);
        // Pulsos que viajan con la luz.
        float phase = fract(vS * 2.6 - uTime * 0.42 + vSeed);
        float pulse = pow(phase, 14.0) * 1.5;
        float alpha = (core * 0.75 + halo) * show * mix(0.45, 1.0, vDim) * (1.0 - 0.45 * uFace);
        if (vGhost > 0.5) { alpha *= step(0.5, fract(vS)) * 0.55; pulse = 0.0; }
        gl_FragColor = vec4(mix(color, vec3(1.0), core * (0.16 + pulse * 0.6) * mix(0.3, 1.0, vDim)), alpha * (0.62 + pulse));
        ${OUTPUT}
      }`, U, { blending: T.NormalBlending }), 12); // Mezcla normal: M1 sigue celeste sobre la retina roja.

    // Láminas de los dos meridianos.
    const sheet = kind => gridGeometry(110, 10, (i, j) => ({ position: [i, (j * 2 - 1) * APERTURE, kind] }), { position: 3 });
    const sheetMaterial = glow(`${RAY_GLSL}
      varying float vKind, vS, vEdge, vDim;
      void main() {
        vec2 e = position.z < 0.5 ? vec2(position.y, 0.0) : vec2(0.0, position.y);
        float x = mix(${START_X.toFixed(2)}, retinaX(e), position.x);
        vKind = position.z; vS = position.x; vEdge = position.y / ${APERTURE}; vDim = spreadAt(e, x);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(rayAt(e, x), 1.0);
      }`, `
      uniform float uTime, uFan1, uFan2; uniform vec3 uC1, uC2; varying float vKind, vS, vEdge, vDim;
      void main() {
        float wave = 0.75 + 0.25 * sin(vS * 60.0 - uTime * 5.0);
        float show = vKind < 0.5 ? uFan1 : uFan2;
        gl_FragColor = vec4(vKind < 0.5 ? uC1 : uC2, 0.17 * wave * show * smoothstep(0.0, 0.12, vS) * (0.6 + 0.4 * abs(vEdge)) * mix(0.35, 1.0, vDim));
        ${OUTPUT}
      }`, U);
    add(sheet(0), sheetMaterial, 10);
    add(sheet(1), sheetMaterial, 10);

    // Envolvente del haz: su sección pasa de elipse a línea, círculo y línea.
    add(gridGeometry(120, 64, (i, j) => ({ position: [i, Math.cos(j * 2 * Math.PI) * APERTURE, Math.sin(j * 2 * Math.PI) * APERTURE] }), { position: 3 }),
      glow(`${RAY_GLSL}
      varying vec3 vP; varying float vS;
      void main() {
        vec4 mv = modelViewMatrix * vec4(rayAt(position.yz, mix(${START_X.toFixed(2)}, retinaX(position.yz), position.x)), 1.0);
        vP = mv.xyz; vS = position.x; gl_Position = projectionMatrix * mv;
      }`, `
      uniform float uTime, uBoth, uFace; varying vec3 vP; varying float vS;
      void main() {
        vec3 N = normalize(cross(dFdx(vP), dFdy(vP)));
        float rim = pow(1.0 - abs(dot(N, normalize(-vP))), 1.6);
        float inside = smoothstep(0.45, 0.62, vS);
        vec3 color = mix(vec3(0.35, 0.7, 0.95), vec3(1.0, 0.82, 0.5), inside);
        gl_FragColor = vec4(color, (0.03 + rim * 0.13) * uBoth * (1.0 - uFace) * smoothstep(0.0, 0.12, vS) * (0.85 + 0.15 * sin(vS * 90.0 - uTime * 6.0)));
        ${OUTPUT}
      }`, U), 9);

    const line = (color, width) => {
      const g = gridGeometry(1, 1, (i, j) => ({ position: [i, j * 2 - 1, 0] }), { position: 3 });
      return add(g, glow(`${RIBBON} uniform vec3 uA, uB; uniform float uWidth; varying vec2 vUv2;
        void main() { vUv2 = position.xy; gl_Position = ribbon(mix(uA, uB, position.x), mix(uA, uB, position.x) + (uB - uA) * 0.5 + vec3(1e-5), position.y, uWidth); }`,
      `uniform vec3 uColor; uniform float uShow; varying vec2 vUv2;
        void main() { float d = vUv2.y * vUv2.y; float ends = smoothstep(0.0, 0.06, vUv2.x) * smoothstep(1.0, 0.94, vUv2.x);
          gl_FragColor = vec4(mix(uColor, vec3(1.0), exp(-d * 26.0) * 0.85), (exp(-d * 18.0) + exp(-d * 3.5) * 0.45) * ends * uShow); ${OUTPUT} }`,
      { uView: U.uView, uA: { value: new T.Vector3() }, uB: { value: new T.Vector3() }, uWidth: { value: width }, uColor: { value: new T.Color(color) }, uShow: { value: 1 } }), 15);
    };

    // Discos suaves: destellos, círculo de menor difusión y mancha sobre la retina.
    const disc = (color, ring) => add(new T.PlaneGeometry(2, 2), glow(
      'varying vec2 vQ; void main() { vQ = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      `uniform vec3 uColor; uniform float uShow; varying vec2 vQ;
        void main() { float r = length(vQ); if (r > 1.0) discard;
          float a = ${ring ? 'exp(-pow((r - 0.72) * 11.0, 2.0)) + 0.22 * smoothstep(0.75, 0.6, r)' : 'smoothstep(1.0, 0.55, r) * 0.55 + exp(-r * r * 7.0) * 0.5'};
          gl_FragColor = vec4(mix(uColor, vec3(1.0), ${ring ? '0.15' : 'exp(-r * r * 9.0) * 0.7'}), a * uShow); ${OUTPUT} }`,
      { uColor: { value: new T.Color(color) }, uShow: { value: 1 } }), 14);
    return { focal1: line(COLORS.m1, 13), focal2: line(COLORS.m2, 13), cmd: disc(COLORS.cmd, true), spot: disc('#ffe9b0', false), spark: disc('#fff4d8', false) };
  }

  // --- LENTE DE ANTEOJO ---
  function buildSpectacle() {
    const group = new T.Group();
    scene.add(group);
    const lens = add(new T.BufferGeometry(), glass('#a9c7ff', { rim: 0.8, base: 0.07, power: 2, shine: 0.8 }), 22, group);
    const rim = add(new T.TorusGeometry(0.635, 0.022, 16, 96), new T.MeshStandardMaterial({ color: '#d9b36a', metalness: 0.75, roughness: 0.28, transparent: true }), 0, group);
    rim.rotation.y = Math.PI / 2;
    rim.position.x = 0.09;
    const axis = add(new T.CylinderGeometry(0.006, 0.006, 1.2, 8), new T.MeshBasicMaterial({ color: COLORS.cmd, transparent: true }), 23, group);
    return { group, lens, rim, axis };
  }

  function shapeSpectacle() {
    const key = [state.sphere, state.cyl, state.axis].join();
    if (key === lensKey) return;
    lensKey = key;
    const opt = calculateOptics(), k = 0.06, radius = 0.62, d1 = direction(opt.ax1), d2 = direction(opt.ax2);
    const center = 0.045 + k * Math.max(opt.p1, opt.p2, 0) * radius * radius;
    const side = back => gridGeometry(20, 72, (i, j) => {
      const a = j * 2 * Math.PI, r = i * radius, y = r * Math.sin(a), z = r * Math.cos(a);
      const m1 = y * d1.y + z * d1.z, m2 = y * d2.y + z * d2.z;
      const thickness = Math.max(0.03, center - k * (opt.p1 * m1 * m1 + opt.p2 * m2 * m2));
      return { position: [0.2 * r * r + (back ? thickness : 0), y, z] };
    }, { position: 3 });
    const front = side(false), rear = side(true), n = front.attributes.position.count;
    const all = new T.BufferGeometry();
    all.setAttribute('position', new T.Float32BufferAttribute([...front.attributes.position.array, ...rear.attributes.position.array], 3));
    const index = [...front.index.array, ...Array.from(rear.index.array, v => v + n)];
    all.setIndex(index);
    all.computeVertexNormals();
    parts.spectacle.lens.geometry.dispose();
    parts.spectacle.lens.geometry = all;
    front.dispose(); rear.dispose();
    parts.spectacle.axis.visible = opt.p1 !== opt.p2;
  }

  // --- LO QUE VE EL OJO ---
  function buildInset() {
    const textures = Object.fromEntries(Object.entries(CHARTS).map(([name, draw]) => [name, paint(512, draw)]));
    const material = new T.ShaderMaterial({
      uniforms: { uMap: { value: textures[chart] }, uB1: { value: new T.Vector2() }, uB2: { value: new T.Vector2() } },
      vertexShader: 'varying vec2 vUv2; void main() { vUv2 = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      // Cada punto se extiende en una elipse: el desenfoque de cada meridiano.
      fragmentShader: `uniform sampler2D uMap; uniform vec2 uB1, uB2; varying vec2 vUv2;
        void main() {
          vec3 sum = vec3(0.0);
          float lod = log2(1.0 + max(length(uB1), length(uB2)) * 512.0 * 0.16);
          for (int i = 0; i < 72; i++) {
            float r = sqrt((float(i) + 0.5) / 72.0), a = float(i) * 2.39996;
            sum += textureLod(uMap, vUv2 + uB1 * r * cos(a) + uB2 * r * sin(a), lod).rgb;
          }
          gl_FragColor = vec4(sum / 72.0, 1.0);
          ${OUTPUT}
        }`,
      depthTest: false, depthWrite: false
    });
    const own = new T.Scene();
    own.add(new T.Mesh(new T.PlaneGeometry(2, 2), material));
    own.children[0].frustumCulled = false;
    return { scene: own, camera: new T.Camera(), material, textures };
  }

  // --- RÓTULOS ---
  // De frente se rotula cada meridiano en el borde de la córnea, siempre en la mitad superior.
  const rimPoint = deg => { const d = direction(((deg % 180) + 180) % 180); return [-1, d.y * 0.88, d.z * 0.88]; };
  const TAGS = [
    { id: 'f1', at: () => [parts.f1, 0, 0], dx: 0, dy: -74, light: true, show: () => now.fan1 > 0.5 },
    { id: 'f2', at: () => [parts.f2, 0, 0], dx: 0, dy: 74, light: true, show: () => now.fan2 > 0.5 },
    { id: 'cmd', at: () => [parts.cmdX, 0, 0], dx: 0, dy: 108, light: true, show: () => now.both > 0.5 && Math.abs(parts.f1 - parts.f2) > 0.03 },
    { id: 'm1', front: true, at: () => rimPoint(now.axis), dx: 0, dy: 0, light: true, show: () => now.fan1 > 0.5 },
    { id: 'm2', front: true, at: () => rimPoint(now.axis + 90), dx: 0, dy: 0, light: true, show: () => now.fan2 > 0.5 },
    { id: 'cornea', text: 'Córnea', at: () => [-1.33, 0.25, 0], dx: -34, dy: -62 },
    { id: 'iris', text: 'Iris', at: () => [-0.96, -0.5, 0.1], dx: -44, dy: 56 },
    { id: 'lens', text: 'Cristalino', at: () => [-0.7, 0.38, 0.1], dx: 0, dy: -84 },
    { id: 'retina', text: 'Retina', at: () => [0.78, 0.7, -0.15], dx: 56, dy: -34 }
  ];

  function buildLabels() {
    for (const tag of TAGS) {
      tag.node = document.createElement('span');
      tag.node.className = 'eye3d-tag' + (tag.light ? ` eye3d-tag--${tag.id}` : '');
      tag.node.textContent = tag.text || '';
      labels.append(tag.node);
      tag.line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      if (tag.light) tag.line.style.stroke = COLORS[{ f1: 'm1', f2: 'm2', m1: 'm1', m2: 'm2', cmd: 'cmd' }[tag.id]];
      leaders.append(tag.line);
    }
  }

  function placeLabels(w, h) {
    const v = new T.Vector3(), narrow = w < 520, frontal = now.yaw < -72, squeeze = Math.min(1, h / 400);
    const same = Math.abs(now.p1 - now.p2) < 0.01 || now.mix > 0.98;
    for (const tag of TAGS) {
      const visible = showLabels && frontal === !!tag.front && (tag.light ? tag.show() && !(same && tag.id === 'f2' && now.fan1 > 0.5) : !narrow && now.zoom < 1.7);
      tag.node.style.display = tag.line.style.display = visible ? '' : 'none';
      if (!visible) continue;
      if (tag.id === 'cmd') tag.node.textContent = 'Menor difusión';
      if (tag.id === 'f1') tag.node.textContent = same && now.fan2 > 0.5 ? 'Foco' : `F1 · ${normAxis(state.axis)}°`;
      if (tag.id === 'm1') tag.node.textContent = `M1 · ${normAxis(state.axis)}°`;
      if (tag.id === 'm2') tag.node.textContent = `M2 · ${normAxis(state.axis + 90)}°`;
      if (tag.id === 'f2') tag.node.textContent = `F2 · ${normAxis(state.axis + 90)}°`;
      v.set(...tag.at()).project(camera);
      const x = (v.x + 1) / 2 * w, y = (1 - v.y) / 2 * h, half = tag.node.offsetWidth / 2 + 6;
      const tx = Math.max(half, Math.min(w - half, x + tag.dx)), ty = Math.max(14, Math.min(h - 14, y + tag.dy * squeeze));
      tag.node.style.transform = `translate(${tx}px, ${ty}px) translate(-50%, -50%)`;
      for (const [name, value] of Object.entries({ x1: x, y1: y, x2: tx, y2: ty })) tag.line.setAttribute(name, value);
    }
  }

  // --- CICLO ---
  function readGoals() {
    const opt = calculateOptics();
    Object.assign(goal, { p1: opt.p1, p2: opt.p2, mix: state.lensActive ? 1 : 0,
      fan1: state.viewMode !== 'm2' ? 1 : 0, fan2: state.viewMode !== 'm1' ? 1 : 0, both: state.viewMode === 'combined' ? 1 : 0 });
    // El eje gira por el camino más corto (45° y 225° son el mismo meridiano).
    goal.axis = now.axis + ((state.axis - now.axis + 90) % 180 + 180) % 180 - 90;
  }

  function approach(dt) {
    let moving = false;
    for (const key in goal) {
      const gap = goal[key] - now[key];
      if (Math.abs(gap) < 0.0015) { now[key] = goal[key]; continue; }
      now[key] += gap * (calm.matches ? 1 : 1 - Math.exp(-dt * (['yaw', 'pitch', 'zoom', 'tx'].includes(key) ? 5 : 7)));
      moving = true;
    }
    return moving;
  }

  function draw() {
    const w = box.clientWidth, h = box.clientHeight;
    if (!w || !h) return;
    const d1 = direction(now.axis), d2 = direction(now.axis + 90), rest = 1 - now.mix;
    const f1 = parts.f1 = focusX(now.p1 * rest), f2 = parts.f2 = focusX(now.p2 * rest);
    U.uF1.value = f1; U.uF2.value = f2; U.uP1.value = now.p1; U.uP2.value = now.p2; U.uMix.value = now.mix;
    U.uD1.value.copy(d1); U.uD2.value.copy(d2);
    U.uFan1.value = now.fan1; U.uFan2.value = now.fan2; U.uBoth.value = now.both;
    const face = U.uFace.value = smooth((-now.yaw - 60) / 22);
    for (const half of parts.lid) { half.visible = face > 0.01; half.material.opacity = face; }
    // Con el ojo cerrado la pupila se ve negra, como en un ojo real.
    const inside = 1 - 0.9 * face;
    for (const glassy of parts.media) glassy.material.uniforms.uOpacity.value = 1 - 0.85 * face;
    for (const half of [parts.back, parts.lid[1]]) {
      half.material.color.set('#978886').multiplyScalar(inside);
      half.material.emissiveIntensity = 0.1 * inside;
      half.material.envMapIntensity = inside;
    }
    // El foco ilumina la retina que tiene cerca.
    parts.lamp.position.set(Math.min(0.93, (f1 + f2) / 2 - 0.06), 0.02, 0);
    U.uTime.value = clock; U.uView.value.set(w, h);

    // En F1 el haz se anula en el meridiano 1 y queda una línea orientada como el meridiano 2, y viceversa.
    const a = f1 - LENS_X, b = f2 - LENS_X, half = APERTURE * 0.8;
    const setLine = (mesh, x, dir, length, show) => {
      const size = Math.max(0.012, length), u = mesh.material.uniforms;
      u.uA.value.set(x, 0, 0).addScaledVector(dir, -size); u.uB.value.set(x, 0, 0).addScaledVector(dir, size);
      u.uShow.value = show * Math.min(1, length * 14);
      mesh.material.depthTest = x < RETINA_R;
    };
    setLine(parts.light.focal1, f1, d2, half * Math.abs(b - a) / b, now.fan1 * now.both);
    setLine(parts.light.focal2, f2, d1, half * Math.abs(a - b) / a, now.fan2 * now.both);
    const cmdX = parts.cmdX = LENS_X + 2 * a * b / (a + b), cmdR = half * Math.abs(b - a) / (a + b);
    const { cmd, spot, spark } = parts.light;
    cmd.position.set(cmdX, 0, 0); cmd.rotation.y = -Math.PI / 2; cmd.scale.setScalar(Math.max(0.001, cmdR / 0.72));
    cmd.material.uniforms.uShow.value = now.both * Math.min(1, cmdR * 25);
    cmd.material.depthTest = cmdX < RETINA_R;

    const s1 = now.fan1 * half * Math.abs(f1 - RETINA_R) / a, s2 = now.fan2 * half * Math.abs(f2 - RETINA_R) / b;
    const basis = new T.Matrix4().makeBasis(d1, d2, new T.Vector3().crossVectors(d1, d2));
    spot.quaternion.setFromRotationMatrix(basis);
    spot.position.set(1.035, 0, 0); spot.scale.set(s1 + 0.045, s2 + 0.045, 1);
    spot.material.uniforms.uShow.value = 0.95 / (1 + (s1 + s2) * 3);
    const sharp = Math.max(0, 1 - (s1 + s2) * 14);
    spark.position.set(1.0, 0, 0); spark.quaternion.copy(camera.quaternion);
    spark.scale.setScalar(0.16 + (playing ? 0.02 * Math.sin(clock * 3) : 0));
    spark.material.uniforms.uShow.value = sharp;

    const { group, lens, rim, axis } = parts.spectacle;
    group.visible = now.mix > 0.01;
    group.position.set(GLASS_X, (1 - now.mix) * 1.1, 0);
    lens.material.uniforms.uOpacity.value = rim.material.opacity = axis.material.opacity = now.mix;
    axis.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d1);

    const yaw = now.yaw * Math.PI / 180, pitch = now.pitch * Math.PI / 180, aspect = w / h;
    const distance = Math.max(3.1, 4.7 / aspect) / 2 / Math.tan(camera.fov * Math.PI / 360) / now.zoom;
    const lift = w < 520 ? 0.4 / now.zoom : 0; // Deja lugar arriba para la vista del paciente.
    camera.position.set(now.tx + distance * Math.sin(yaw) * Math.cos(pitch), lift + distance * Math.sin(pitch), distance * Math.cos(yaw) * Math.cos(pitch));
    camera.lookAt(now.tx, lift, 0);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, w, h);
    renderer.clear();
    renderer.render(scene, camera);

    // Vista del paciente.
    const view = frame.getBoundingClientRect(), home = box.getBoundingClientRect();
    const ux = inset.material.uniforms, [b1, b2] = patientBlur(now.p1 * rest, now.p2 * rest, now.axis);
    ux.uB1.value.set(...b1);
    ux.uB2.value.set(...b2);
    const x = view.left - home.left, y = home.bottom - view.bottom;
    renderer.setViewport(x, y, view.width, view.height);
    renderer.setScissor(x, y, view.width, view.height);
    renderer.setScissorTest(true);
    renderer.render(inset.scene, inset.camera);
    renderer.setScissorTest(false);
    placeLabels(w, h);
  }

  function resize() {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * quality);
    renderer.setSize(box.clientWidth, box.clientHeight, false);
  }

  function tick(time) {
    frameId = 0;
    const gap = last ? time - last : 16;
    last = time;
    const dt = Math.min(0.05, gap / 1000);
    if (playing) clock += dt;
    const moving = approach(dt);
    draw();
    // En equipos lentos baja la resolución antes que la fluidez.
    if (gap < 250) { slow += gap; frames++; }
    if (frames >= 45) {
      if (slow / frames > 27 && quality > 0.55) { quality *= 0.82; resize(); }
      slow = frames = 0;
    }
    if (playing || moving) wake(); else last = 0;
  }

  const is3d = () => wanted && status !== 'failed';

  function wake() {
    corte2d.wake();
    if (!frameId && status === 'ready' && wanted && onScreen && !document.hidden) frameId = requestAnimationFrame(tick);
  }

  // --- INTERACCIÓN ---
  function setView(name) {
    const view = VIEWS[name];
    Object.assign(goal, { yaw: view.yaw, pitch: view.pitch, zoom: view.zoom, tx: view.target[0] });
    wake();
  }
  function orbit(dx, dy) {
    goal.yaw = Math.max(-120, Math.min(75, goal.yaw - dx));
    goal.pitch = Math.max(-55, Math.min(65, goal.pitch + dy));
    wake();
  }
  function zoom(factor) {
    goal.zoom = Math.max(0.7, Math.min(3.2, goal.zoom * factor));
    wake();
  }

  function bindInput() {
    const pointers = new Map();
    let spread = 0;
    canvas.addEventListener('pointerdown', e => {
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      canvas.setPointerCapture(e.pointerId);
      spread = 0;
    });
    canvas.addEventListener('pointermove', e => {
      const before = pointers.get(e.pointerId);
      if (!before) return;
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      if (pointers.size === 1) return orbit((e.clientX - before[0]) * 0.35, (e.clientY - before[1]) * 0.3);
      const [p, q] = [...pointers.values()], size = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (spread) zoom(size / spread);
      spread = size;
    });
    for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, e => { pointers.delete(e.pointerId); spread = 0; });
    canvas.addEventListener('keydown', e => {
      const move = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, 6], ArrowDown: [0, -6] }[e.key];
      const scale = { '+': 1.15, '-': 1 / 1.15 }[e.key];
      if (!move && !scale) return;
      e.preventDefault();
      if (move) orbit(...move); else zoom(scale);
    });
  }

  // --- ARRANQUE Y ALTERNATIVA 2D ---
  function build() {
    T = window.THREE_OJO;
    renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.autoClear = false;
    renderer.setClearColor(0x000000, 0);
    scene = new T.Scene();
    camera = new T.PerspectiveCamera(28, 1, 0.1, 60);
    const uniform = value => ({ value });
    U = { uF1: uniform(1), uF2: uniform(1), uP1: uniform(0), uP2: uniform(0), uMix: uniform(0), uTime: uniform(0), uView: uniform(new T.Vector2(1, 1)),
      uD1: uniform(new T.Vector3()), uD2: uniform(new T.Vector3()), uFan1: uniform(1), uFan2: uniform(1), uBoth: uniform(1), uFace: uniform(0),
      uC1: uniform(new T.Color(COLORS.m1)), uC2: uniform(new T.Color(COLORS.m2)) };
    buildStudio();
    const { lid, back, media } = buildAnatomy();
    parts = { lid, back, media, light: buildLight(), spectacle: buildSpectacle(), lamp: scene.children.find(child => child.isPointLight), f1: 1, f2: 1, cmdX: 1 };
    inset = buildInset();
    buildLabels();
    bindInput();
    new ResizeObserver(() => { if (status === 'ready') { resize(); if (wanted) draw(); } }).observe(box);
    canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); fail('Se interrumpió la aceleración gráfica. Se muestra el corte 2D.'); });
    status = 'ready';
    resize();
    update();
    Object.assign(now, { p1: goal.p1, p2: goal.p2, axis: goal.axis, mix: goal.mix });
  }

  function fail(message) {
    status = 'failed';
    el('eye3dMessage').textContent = message;
    el('eyeMode3d').disabled = true;
    setMode(false, false);
  }

  function load() {
    if (status !== 'idle') return;
    status = 'loading';
    const script = document.createElement('script');
    script.src = 'vendor/three-ojo.min.js';
    script.onload = () => {
      try { build(); wake(); } catch (error) { console.error(error); fail('Este navegador no pudo iniciar el modelo 3D. Se muestra el corte 2D.'); }
    };
    script.onerror = () => fail('No se pudo cargar el modelo 3D. Se muestra el corte 2D.');
    document.head.append(script);
  }

  function setMode(use3d, remember = true) {
    wanted = use3d;
    stage.dataset.mode = use3d ? '3d' : '2d';
    el('eyeMode3d').classList.toggle('active', use3d);
    el('eyeMode2d').classList.toggle('active', !use3d);
    el('eyeMode3d').setAttribute('aria-pressed', String(use3d));
    el('eyeMode2d').setAttribute('aria-pressed', String(!use3d));
    if (remember) try { localStorage.setItem('laboratorio-optica-vista', use3d ? '3d' : '2d'); } catch (e) {}
    if (status !== 'failed') el('eye3dMessage').textContent = (use3d ? 'Arrastrá para girar el modelo. ' : '') + 'Las distancias focales están exageradas para que se distingan.';
    if (use3d) load();
    drawEyeCanvas();
    wake();
  }

  function update() {
    if (status !== 'ready') return;
    readGoals();
    shapeSpectacle();
    canvas.setAttribute('aria-label', 'Modelo 3D del ojo con el haz de luz. ' + el('eyeReading').textContent + ' Las flechas giran la vista; más y menos la acercan.');
    wake();
  }

  function start() {
    let saved = null;
    try { saved = localStorage.getItem('laboratorio-optica-vista'); } catch (e) {}
    new IntersectionObserver(entries => { onScreen = entries[0].isIntersecting; last = 0; wake(); }).observe(box);
    new ResizeObserver(() => { if (!is3d()) drawEyeCanvas(); }).observe(stage);
    document.addEventListener('visibilitychange', () => { last = 0; wake(); });
    el('eyePlay').setAttribute('aria-pressed', String(playing));
    setMode(saved !== '2d', false);
  }

  return {
    start, update, setMode, setView, zoom,
    is3d, drawPatientView,
    moving2d: () => !is3d() && playing && onScreen && !document.hidden,
    togglePlay() { playing = !playing; el('eyePlay').setAttribute('aria-pressed', String(playing)); last = 0; if (!is3d()) drawEyeCanvas(); wake(); },
    toggleLabels() { showLabels = !showLabels; el('eyeTags').setAttribute('aria-pressed', String(showLabels)); if (status === 'ready') draw(); },
    toggleChart() {
      chart = chart === 'letters' ? 'dial' : 'letters';
      if (inset) inset.material.uniforms.uMap.value = inset.textures[chart];
      frame.setAttribute('aria-label', chart === 'letters' ? 'Lo que ve el ojo: cartilla de letras. Cambiar a reloj astigmático' : 'Lo que ve el ojo: reloj astigmático. Cambiar a cartilla de letras');
      if (!is3d()) drawEyeCanvas(); else if (status === 'ready') draw();
    },
    toggleFullscreen() { if (document.fullscreenElement) document.exitFullscreen(); else stage.requestFullscreen?.().catch(() => {}); },
    stats: () => ({ status, quality, frame: renderer?.info.render.frame, now: { ...now }, parts: parts && { f1: parts.f1, f2: parts.f2, cmdX: parts.cmdX } })
  };
})();
