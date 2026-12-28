// Recorrido de estudio: avance guardado, ejercicios por módulo y autoevaluación.
// Usa las funciones y el estado globales definidos en index.html.

const STUDY_KEY = 'laboratorio-optica';
const EXERCISE_GOAL = 3;
const ROUND_LENGTH = 10;
const PASS_RATE = 0.7;

const STUDY_STEPS = [
  { id: 'eye', label: 'Rayos y ojo', tab: 'eye' },
  { id: 'cross', label: 'Cruz óptica', tab: 'cross' },
  { id: 'demo', label: 'Demostración', tab: 'lensometer', mode: 'demo' },
  { id: 'guided', label: 'Práctica guiada', tab: 'lensometer', mode: 'guided' },
  { id: 'exam', label: 'Examen de taller', tab: 'lensometer', mode: 'blind' },
  { id: 'quiz', label: 'Autoevaluación', tab: 'quiz' }
];

const newRound = () => ({ answered: 0, score: 0, topics: {} });
const study = { done: {}, hits: { eye: 0, cross: 0 }, round: newRound(), best: null };
let studyReady = false;
let savedTab = 'eye';

const pick = list => list[Math.floor(Math.random() * list.length)];
function shuffle(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// --- AVANCE GUARDADO ---
function saveSession() {
  if (!studyReady) return;
  try {
    localStorage.setItem(STUDY_KEY, JSON.stringify({
      ...study, tab: state.activeMainTab, recipe: [state.sphere, state.cyl, state.axis]
    }));
  } catch (e) { /* Sin almacenamiento, la app funciona igual pero no recuerda el avance. */ }
}

function restoreSession() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(STUDY_KEY)); } catch (e) {}
  if (!saved || typeof saved !== 'object') return;
  for (const step of STUDY_STEPS) if (saved.done?.[step.id]) study.done[step.id] = true;
  for (const id of ['eye', 'cross']) study.hits[id] = Math.min(EXERCISE_GOAL, Number(saved.hits?.[id]) || 0);
  if (saved.round && saved.round.answered <= ROUND_LENGTH && saved.round.topics) study.round = saved.round;
  if (Number.isFinite(saved.best)) study.best = saved.best;
  if (Array.isArray(saved.recipe) && saved.recipe.length === 3 && saved.recipe.every(Number.isFinite)) {
    [state.sphere, state.cyl, state.axis] = saved.recipe;
    sphereInput.value = state.sphere;
    cylInput.value = state.cyl;
    axisInput.value = state.axis;
  }
  if (STUDY_STEPS.some(step => step.tab === saved.tab)) savedTab = saved.tab;
}

function startStudy() {
  studyReady = true;
  newEyeExercise();
  newCrossExercise();
  if (study.round.answered >= ROUND_LENGTH) renderRoundSummary();
  else nextQuizQuestion();
  if (savedTab !== 'eye') switchMainTab(savedTab);
  renderStudyPath();
}

function resetStudy() {
  if (!confirm('¿Borrar los pasos completados y los puntajes guardados?')) return;
  Object.assign(study, { done: {}, hits: { eye: 0, cross: 0 }, round: newRound(), best: null });
  newEyeExercise();
  newCrossExercise();
  nextQuizQuestion();
  renderStudyPath();
  saveSession();
}

// --- RECORRIDO ---
function currentStudyStep() {
  return STUDY_STEPS.find(step => step.tab === state.activeMainTab &&
    (!step.mode || step.mode === frontoState.practiceMode));
}

function goToStudyStep(id) {
  const step = STUDY_STEPS.find(item => item.id === id);
  if (state.activeMainTab !== step.tab) switchMainTab(step.tab);
  if (step.mode) setFrontoPracticeMode(step.mode);
  renderStudyPath();
}

function completeStudyStep(id) {
  study.done[id] = true;
  renderStudyPath();
  saveSession();
}

function renderStudyPath() {
  if (!studyReady) return;
  const box = document.getElementById('studyPath');
  const focused = box.contains(document.activeElement) ? document.activeElement.dataset.step : null;
  const current = currentStudyStep();
  const completed = STUDY_STEPS.filter(step => study.done[step.id]).length;
  const pending = STUDY_STEPS.filter(step => !study.done[step.id] && step !== current);
  const next = pending.find(step => STUDY_STEPS.indexOf(step) > STUDY_STEPS.indexOf(current)) ?? pending[0];
  box.innerHTML = `
    <span class="path-count">${completed} de ${STUDY_STEPS.length} pasos</span>
    <ol class="path-steps">${STUDY_STEPS.map(step => `
      <li><button type="button" data-step="${step.id}" class="path-step${study.done[step.id] ? ' done' : ''}"
        ${step === current ? 'aria-current="step"' : ''} onclick="goToStudyStep('${step.id}')">
        <span aria-hidden="true">${study.done[step.id] ? '✓' : STUDY_STEPS.indexOf(step) + 1}</span>
        ${step.label}${study.done[step.id] ? '<span class="visually-hidden"> (completado)</span>' : ''}</button></li>`).join('')}
    </ol>
    ${next ? `<button type="button" class="path-next" data-step="next" aria-label="Siguiente: ${next.label}" onclick="goToStudyStep('${next.id}')">Siguiente<span class="path-next-name">: ${next.label.toLowerCase()}</span></button>` : ''}
    ${completed || study.round.answered ? '<button type="button" class="path-reset" data-step="reset" onclick="resetStudy()">Borrar avance</button>' : ''}`;
  if (focused) box.querySelector(`[data-step="${focused}"]`)?.focus();
}

function exerciseProgress(id) {
  return study.done[id]
    ? '<span class="exercise-count done">Módulo completado</span>'
    : `<span class="exercise-count">${study.hits[id]} de ${EXERCISE_GOAL}</span>`;
}

function registerHit(id) {
  study.hits[id] = Math.min(EXERCISE_GOAL, study.hits[id] + 1);
  if (study.hits[id] >= EXERCISE_GOAL) completeStudyStep(id);
  else saveSession();
  document.querySelector(`#exercise${id === 'eye' ? 'Eye' : 'Cross'} .exercise-count`).outerHTML = exerciseProgress(id);
}

// --- EJERCICIO 1: ARMAR UN CASO ---
let eyeTask = null;

function newEyeExercise() {
  const types = ['Astigmatismo miópico simple', 'Astigmatismo hipermetrópico simple', 'Astigmatismo miópico compuesto',
    'Astigmatismo hipermetrópico compuesto', 'Astigmatismo mixto'];
  eyeTask = {
    diagnosis: pick(types.filter(type => type !== eyeTask?.diagnosis)),
    cyl: pick([-3, -2, -1.5, 1.5, 2, 3]), axis: pick([20, 60, 90, 110, 160, 180]), solved: false
  };
  document.getElementById('exerciseEye').innerHTML = `
    <div class="exercise-head"><h3 id="exerciseEyeTitle">Practicá: armá el caso</h3>${exerciseProgress('eye')}</div>
    <p>Con un cilindro de <strong>${formatDiopter(eyeTask.cyl)}</strong> a <strong>${eyeTask.axis}°</strong>, elegí la esfera para obtener un <strong>${eyeTask.diagnosis.toLowerCase()}</strong>.</p>
    <div class="exercise-actions">
      <button type="button" class="step-btn step-btn--primary" onclick="checkEyeExercise()">Comprobar</button>
      <button type="button" class="step-btn" onclick="newEyeExercise()">Otro caso</button>
    </div>
    <p class="exercise-feedback" id="eyeFeedback" role="status"></p>`;
}

function checkEyeExercise() {
  const box = document.getElementById('eyeFeedback');
  const optics = calculateOptics();
  let message = '';
  if (state.cyl !== eyeTask.cyl) message = `El cilindro tiene que ser ${formatDiopter(eyeTask.cyl)}; ahora es ${formatDiopter(state.cyl)}.`;
  else if (normAxis(state.axis) !== eyeTask.axis) message = `El eje tiene que ser ${eyeTask.axis}°; ahora es ${normAxis(state.axis)}°.`;
  else if (optics.diagnosis !== eyeTask.diagnosis) {
    message = `Los meridianos quedan en ${formatDiopter(optics.p1)} y ${formatDiopter(optics.p2)}: es ${optics.diagnosis.toLowerCase()}. Cambiá la esfera.`;
  }
  box.dataset.result = message ? 'wrong' : 'correct';
  box.textContent = message || `Correcto. Los meridianos quedan en ${formatDiopter(optics.p1)} y ${formatDiopter(optics.p2)}.`;
  if (!message && !eyeTask.solved) {
    eyeTask.solved = true;
    registerHit('eye');
  }
}

// --- EJERCICIO 2: LEER LA CRUZ Y TRANSPONER ---
let crossTask = null;

function newCrossExercise() {
  crossTask = { sph: pick([-4, -2.5, -1.25, 0.75, 1.5, 3]), cyl: pick([-2.5, -1.75, -0.75, 1, 1.5, 2.25]),
    axis: pick([15, 40, 90, 120, 165, 180]), solved: false };
  const field = (id, label, unit) => `
    <label class="exercise-field"><span>${label}</span>
      <span class="exercise-input"><input id="${id}" type="text" inputmode="text" autocomplete="off" spellcheck="false">${unit}</span></label>`;
  document.getElementById('exerciseCross').innerHTML = `
    <div class="exercise-head"><h3 id="exerciseCrossTitle">Practicá: resolvé la cruz</h3>${exerciseProgress('cross')}</div>
    <p>Receta: <strong class="rx-mono">${formatRecipe(crossTask.sph, crossTask.cyl, crossTask.axis)}</strong>. Resolvela sin cargarla arriba y después verificá en el diagrama.</p>
    <form onsubmit="event.preventDefault(); checkCrossExercise()">
      <div class="exercise-fields">
        ${field('crossM1', `Potencia a ${crossTask.axis}°`, 'D')}
        ${field('crossM2', `Potencia a ${normAxis(crossTask.axis + 90)}°`, 'D')}
        ${field('crossSph', 'Esfera transpuesta', 'D')}
        ${field('crossCyl', 'Cilindro transpuesto', 'D')}
        ${field('crossAxis', 'Eje transpuesto', '°')}
      </div>
      <div class="exercise-actions">
        <button type="submit" class="step-btn step-btn--primary">Comprobar</button>
        <button type="button" class="step-btn" onclick="applyPreset(crossTask.sph, crossTask.cyl, crossTask.axis)">Ver en el diagrama</button>
        <button type="button" class="step-btn" onclick="newCrossExercise()">Otra receta</button>
      </div>
    </form>
    <p class="exercise-feedback" id="crossFeedback" role="status"></p>`;
}

function checkCrossExercise() {
  const { sph, cyl, axis } = crossTask;
  const total = sph + cyl;
  const checks = [
    ['crossM1', sph, 'En el meridiano del eje actúa solo la esfera.'],
    ['crossM2', total, 'En el meridiano perpendicular se suman esfera y cilindro.'],
    ['crossSph', total, 'La nueva esfera es la suma de esfera y cilindro.'],
    ['crossCyl', -cyl, 'El cilindro conserva su valor y cambia de signo.'],
    ['crossAxis', normAxis(axis + 90), 'El eje gira 90°.']
  ];
  const hints = new Set();
  let first = null;
  for (const [id, expected, hint] of checks) {
    const input = document.getElementById(id);
    const raw = input.value.trim().replace(',', '.').replace('−', '-');
    let value = raw === '' ? NaN : Number(raw);
    if (id === 'crossAxis' && value === 0) value = 180;
    const ok = Math.abs(value - expected) < 0.001;
    input.setAttribute('aria-invalid', String(!ok));
    if (!ok) { hints.add(hint); first ??= input; }
  }
  const box = document.getElementById('crossFeedback');
  box.dataset.result = first ? 'wrong' : 'correct';
  box.textContent = first ? 'Revisá los campos marcados. ' + [...hints].join(' ') : 'Correcto. Las dos escrituras describen la misma lente.';
  if (first) first.focus();
  else if (!crossTask.solved) {
    crossTask.solved = true;
    registerHit('cross');
  }
}

// --- AUTOEVALUACIÓN ---
const TOPICS = {
  vicio: { label: 'Vicios de refracción', step: 'eye' },
  equivalente: { label: 'Equivalente esférico', step: 'eye' },
  cruz: { label: 'Cruz óptica', step: 'cross' },
  transposicion: { label: 'Transposición', step: 'cross' },
  lectura: { label: 'Lecturas del frontofocómetro', step: 'guided' },
  procedimiento: { label: 'Procedimiento de taller', step: 'demo' }
};

const randomRecipe = () => ({
  sph: pick([-4, -3, -2.5, -2, -1.5, -1, 0, 1, 1.5, 2, 2.5, 3]),
  cyl: pick([-3, -2.5, -2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2, 3]),
  axis: pick([10, 30, 45, 90, 120, 135, 180])
});

const PROCEDURE_BANK = [
  ['¿Qué se hace antes de medir la primera lente?', 'Enfocar la retícula con el ocular y comprobar el cero',
    ['Bajar la pinza sin lente', 'Marcar los tres puntos', 'Llevar el eje a 90°'],
    'Si el ocular no está ajustado al observador, todas las lecturas quedan corridas.'],
  ['¿Desde qué lado conviene enfocar el ocular?', 'Desde el lado positivo, hasta la primera nitidez',
    ['Desde el lado negativo, hasta la primera nitidez', 'Desde el cero, hacia cualquier lado', 'No importa, el resultado es el mismo'],
    'Partir del positivo evita que el observador acomode.'],
  ['¿Qué cara de la lente se apoya para medir la potencia de vértice posterior?', 'La cara posterior',
    ['La cara anterior', 'Cualquiera de las dos', 'El borde de la lente'],
    'La potencia de la receta se expresa respecto del vértice posterior.'],
  ['Los trazos de la mira aparecen partidos. ¿Qué indica?', 'El eje del instrumento no coincide con el de la lente',
    ['La lente es esférica', 'El ocular está desenfocado', 'La lámpara tiene poca intensidad'],
    'Al girar el eje hasta que los trazos sean continuos, se lee el eje del cilindro.'],
  ['Las dos familias de líneas enfocan con la misma potencia. ¿Qué lente es?', 'Esférica',
    ['Cilíndrica pura', 'Esferocilíndrica', 'Prismática'],
    'Si P1 y P2 coinciden, el cilindro es cero.'],
  ['La mira queda desplazada del centro de la retícula. ¿Qué se está observando?', 'Un efecto prismático por descentrado',
    ['Un cilindro oblicuo', 'Un error del cero', 'Un ocular mal enfocado'],
    'Hay que mover la lente hasta que el centro óptico coincida con la retícula.']
];

const QUESTION_MAKERS = {
  vicio() {
    const all = ['Miopía simple', 'Hipermetropía simple', 'Astigmatismo miópico simple', 'Astigmatismo hipermetrópico simple',
      'Astigmatismo miópico compuesto', 'Astigmatismo hipermetrópico compuesto', 'Astigmatismo mixto', 'Emetropía'];
    // Se elige primero el diagnóstico para que todos salgan con la misma frecuencia.
    const target = pick(all);
    let recipe, optics;
    do {
      recipe = randomRecipe();
      optics = calculateOptics(recipe.sph, recipe.cyl, recipe.axis);
    } while (optics.diagnosis !== target);
    return { recipe, text: '¿Qué condición refractiva corresponde a esta receta?', right: target,
      wrong: shuffle(all.filter(name => name !== target)).slice(0, 3),
      why: `Los meridianos quedan en ${formatDiopter(optics.p1)} y ${formatDiopter(optics.p2)}. ${optics.explanation}` };
  },
  equivalente() {
    const recipe = randomRecipe(), { sph, cyl } = recipe;
    return { recipe, text: '¿Cuál es el equivalente esférico?', right: formatDiopter(sph + cyl / 2),
      wrong: [formatDiopter(sph + cyl), formatDiopter(sph), formatDiopter(sph - cyl / 2)],
      why: `Es la esfera más la mitad del cilindro: ${formatDiopter(sph)} y ${formatDiopter(cyl / 2)}.` };
  },
  cruz() {
    const recipe = randomRecipe(), { sph, cyl, axis } = recipe;
    return { recipe, text: `¿Qué potencia actúa en el meridiano de ${normAxis(axis + 90)}°?`, right: formatDiopter(sph + cyl),
      wrong: [formatDiopter(sph), formatDiopter(cyl), formatDiopter(sph - cyl)],
      why: `Ese meridiano es perpendicular al eje: se suman esfera y cilindro. A ${axis}° actúa solo la esfera.` };
  },
  transposicion() {
    const recipe = randomRecipe(), { sph, cyl, axis } = recipe;
    return { recipe, text: '¿Cuál es la receta transpuesta?', right: formatRecipe(sph + cyl, -cyl, axis + 90),
      wrong: [formatRecipe(sph + cyl, cyl, axis + 90), formatRecipe(sph, -cyl, axis + 90), formatRecipe(sph + cyl, -cyl, axis)],
      why: 'Se suman esfera y cilindro, se invierte el signo del cilindro y se gira el eje 90°.' };
  },
  lectura() {
    const recipe = randomRecipe(), { sph, cyl, axis } = recipe, second = sph + cyl;
    return { recipe, given: `P1 ${formatDiopter(sph)} a ${axis}° · P2 ${formatDiopter(second)}`,
      text: '¿Qué receta corresponde a estas dos lecturas?', right: formatRecipe(sph, cyl, axis),
      wrong: [formatRecipe(sph, second, axis), formatRecipe(sph, -cyl, axis), formatRecipe(sph, cyl, axis + 90)],
      why: `La esfera es P1 y el cilindro es P2 menos P1: ${formatDiopter(cyl)}. El eje es el de la primera lectura.` };
  },
  procedimiento() {
    const [text, right, wrong, why] = pick(PROCEDURE_BANK);
    return { recipe: null, text, right, wrong, why };
  }
};

let roundTopics = [];
let question = null;

function nextQuizQuestion() {
  if (!roundTopics.length) {
    const ids = Object.keys(TOPICS);
    roundTopics = shuffle([...ids, ...shuffle(ids).slice(0, ROUND_LENGTH - ids.length)]);
  }
  const topic = roundTopics.pop();
  const previous = question?.text + question?.given;
  let next;
  // Se descartan recetas que dejarían dos opciones iguales o repetirían la pregunta anterior.
  do {
    next = QUESTION_MAKERS[topic]();
    if (next.recipe && !next.given) next.given = formatRecipe(next.recipe.sph, next.recipe.cyl, next.recipe.axis);
  } while (new Set([next.right, ...next.wrong]).size < 4 || next.text + next.given === previous);
  question = { ...next, topic, options: shuffle([next.right, ...next.wrong]) };
  const number = study.round.answered + 1;
  document.getElementById('quizSheet').innerHTML = `
    <div class="quiz-header">
      <div><h2>Pregunta ${number} de ${ROUND_LENGTH}</h2><p>${TOPICS[topic].label}</p></div>
      <div class="score-badge" id="quizScore">${study.round.score} de ${study.round.answered} correctas</div>
    </div>
    ${question.given ? `<div class="quiz-recipe-bar"><code class="quiz-recipe-code">${question.given}</code></div>` : ''}
    <div class="quiz-body">
      <div class="question-box" id="quizQuestionText">${question.text}</div>
      <div class="options-grid" role="group" aria-labelledby="quizQuestionText">${question.options.map((option, i) => `
        <button type="button" class="quiz-opt-btn" onclick="answerQuiz(${i})">${'ABCD'[i]}) ${option}</button>`).join('')}
      </div>
      <div class="feedback-box" id="quizFeedbackBox" role="status"></div>
      <div class="quiz-actions" id="quizActions"></div>
    </div>`;
}

function answerQuiz(selected) {
  const round = study.round;
  const correct = question.options[selected] === question.right;
  const tally = round.topics[question.topic] ??= { right: 0, total: 0 };
  round.answered++;
  tally.total++;
  if (correct) { round.score++; tally.right++; }
  document.querySelectorAll('.quiz-opt-btn').forEach((button, i) => {
    button.disabled = true;
    if (question.options[i] === question.right) button.classList.add('correct');
    else if (i === selected) button.classList.add('wrong');
  });
  document.getElementById('quizScore').textContent = `${round.score} de ${round.answered} correctas`;
  const feedback = document.getElementById('quizFeedbackBox');
  feedback.style.display = 'block';
  feedback.dataset.result = correct ? 'correct' : 'wrong';
  feedback.innerHTML = `<strong class="${correct ? 'state-ok' : 'state-bad'}">${correct ? 'Respuesta correcta.' : 'Respuesta incorrecta.'}</strong>
    ${correct ? '' : `La opción correcta es ${question.right}.`}<p>${question.why}</p>`;
  const finished = round.answered >= ROUND_LENGTH;
  document.getElementById('quizActions').innerHTML = `
    ${question.recipe ? '<button type="button" class="step-btn" onclick="exploreQuizRecipe()">Explorar receta</button>' : ''}
    <button type="button" class="step-btn step-btn--primary" id="quizNextBtn" onclick="${finished ? 'renderRoundSummary(true)' : 'advanceQuiz()'}">${finished ? 'Ver resultado' : 'Siguiente pregunta'}</button>`;
  if (finished) {
    const rate = round.score / ROUND_LENGTH;
    study.best = Math.max(study.best ?? 0, round.score);
    if (rate >= PASS_RATE) study.done.quiz = true;
  }
  renderStudyPath();
  saveSession();
  document.getElementById('quizNextBtn').focus({ preventScroll: true });
}

function advanceQuiz() {
  nextQuizQuestion();
  document.querySelector('.quiz-opt-btn').focus({ preventScroll: true });
}

function exploreQuizRecipe() {
  // Sin lente correctora: con ella el defecto que se quiere estudiar no se ve.
  correctiveLensCheck.checked = false;
  state.lensActive = false;
  applyPreset(question.recipe.sph, question.recipe.cyl, question.recipe.axis);
  switchMainTab(TOPICS[question.topic].step === 'cross' ? 'cross' : 'eye');
}

function renderRoundSummary(focus = false) {
  const round = study.round;
  const passed = round.score / ROUND_LENGTH >= PASS_RATE;
  const rows = Object.entries(round.topics).filter(([id]) => TOPICS[id]);
  const weak = rows.filter(([, tally]) => tally.right < tally.total);
  document.getElementById('quizSheet').innerHTML = `
    <div class="quiz-header">
      <div><h2 id="roundTitle" tabindex="-1">${passed ? 'Ronda aprobada' : 'Ronda por repasar'}</h2>
        <p>Se aprueba con ${ROUND_LENGTH * PASS_RATE} de ${ROUND_LENGTH}. Mejor resultado: ${study.best ?? round.score}.</p></div>
      <div class="score-badge" id="quizScore">${round.score} de ${ROUND_LENGTH} correctas</div>
    </div>
    <div class="quiz-body">
      <ul class="round-topics">${rows.map(([id, tally]) => `
        <li><span>${TOPICS[id].label}</span><span class="rx-mono">${tally.right} de ${tally.total}</span>
          ${tally.right < tally.total ? `<button type="button" class="step-btn step-btn--sm" onclick="goToStudyStep('${TOPICS[id].step}')">Repasar</button>` : '<span class="state-ok">Bien</span>'}</li>`).join('')}
      </ul>
      ${weak.length ? '' : '<p>No quedaron temas por repasar.</p>'}
      <div class="quiz-actions"><button type="button" class="step-btn step-btn--primary" onclick="restartRound()">Nueva ronda</button></div>
    </div>`;
  if (focus) document.getElementById('roundTitle').focus({ preventScroll: true });
}

function restartRound() {
  study.round = newRound();
  roundTopics = [];
  saveSession();
  advanceQuiz();
}
