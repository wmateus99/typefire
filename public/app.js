const STAGES = [
  { name: 'Fácil', minPoints: 0, timeLimit: 12 },
  { name: 'Médio', minPoints: 40, timeLimit: 10 },
  { name: 'Difícil', minPoints: 90, timeLimit: 8 }
];

const state = {
  user: { fullName: '', code: '' },
  points: 0,
  stage: STAGES[0],
  currentPrompt: '',
  prompts: { Fácil: [], Médio: [], Difícil: [] },
  timer: null,
  remaining: 0,
  ended: false
};

const fullNameEl = document.getElementById('fullName');
const codeEl = document.getElementById('code');
const startBtn = document.getElementById('startBtn');
const gameCard = document.getElementById('gameCard');
const stageEl = document.getElementById('stage');
const pointsEl = document.getElementById('points');
const timeEl = document.getElementById('time');
const promptTextEl = document.getElementById('promptText');
const typingInputEl = document.getElementById('typingInput');
const desistBtn = document.getElementById('desistBtn');
const saveBtn = document.getElementById('saveBtn');
const statusEl = document.getElementById('status');
const top3List = document.getElementById('top3List');
const generalList = document.getElementById('generalList');

function updateStage() {
  const next = [...STAGES].reverse().find((stage) => state.points >= stage.minPoints) || STAGES[0];
  state.stage = next;
  stageEl.textContent = state.stage.name;
}

function choosePrompt() {
  const options = state.prompts[state.stage.name] || [];
  if (options.length === 0) {
    state.currentPrompt = 'sem frases cadastradas';
  } else {
    const idx = Math.floor(Math.random() * options.length);
    state.currentPrompt = options[idx].text;
  }
  promptTextEl.textContent = state.currentPrompt;
  typingInputEl.value = '';
  typingInputEl.focus();
}

function stopTimer() {
  if (state.timer) {
    clearInterval(state.timer);
    state.timer = null;
  }
}

function startRoundTimer() {
  stopTimer();
  state.remaining = state.stage.timeLimit;
  timeEl.textContent = state.remaining;

  state.timer = setInterval(() => {
    state.remaining -= 1;
    timeEl.textContent = state.remaining;

    if (state.remaining <= 0) {
      endGame('Tempo esgotado! Você perdeu.');
    }
  }, 1000);
}

function nextRound() {
  updateStage();
  choosePrompt();
  startRoundTimer();
}

function updatePoints(delta) {
  state.points += delta;
  pointsEl.textContent = state.points;
}

function endGame(message) {
  if (state.ended) return;
  state.ended = true;
  stopTimer();
  typingInputEl.disabled = true;
  saveBtn.disabled = false;
  statusEl.textContent = `${message} Pontuação final: ${state.points}`;
}

async function fetchPrompts() {
  const res = await fetch('/api/prompts');
  state.prompts = await res.json();
}

async function fetchRankings() {
  const res = await fetch('/api/rankings');
  const data = await res.json();

  top3List.innerHTML = '';
  data.top3.forEach((row) => {
    const li = document.createElement('li');
    li.textContent = `${row.full_name} (${row.code}) - ${row.points} pts`;
    top3List.appendChild(li);
  });

  generalList.innerHTML = '';
  data.general.forEach((row, idx) => {
    const li = document.createElement('li');
    li.textContent = `#${idx + 1} ${row.full_name} (${row.code}) - melhor: ${row.best_points} pts / partidas: ${row.rounds_played}`;
    generalList.appendChild(li);
  });

  if (data.top3.length === 0) {
    top3List.innerHTML = '<li>Ainda sem recordes.</li>';
  }
  if (data.general.length === 0) {
    generalList.innerHTML = '<li>Ainda sem pontuações.</li>';
  }
}

startBtn.addEventListener('click', async () => {
  const fullName = fullNameEl.value.trim();
  const code = codeEl.value.trim();

  if (!fullName || !code) {
    statusEl.textContent = 'Preencha nome completo e código para iniciar.';
    return;
  }

  state.user = { fullName, code };
  state.points = 0;
  state.ended = false;
  pointsEl.textContent = '0';
  saveBtn.disabled = true;
  typingInputEl.disabled = false;
  statusEl.textContent = 'Jogo iniciado! Digite a frase corretamente.';

  await fetchPrompts();
  gameCard.classList.remove('hidden');
  nextRound();
});

typingInputEl.addEventListener('input', () => {
  if (state.ended) return;
  const typed = typingInputEl.value;

  if (typed === state.currentPrompt) {
    const gained = state.stage.name === 'Fácil' ? 10 : state.stage.name === 'Médio' ? 15 : 20;
    updatePoints(gained);
    statusEl.textContent = `Acertou! +${gained} pontos.`;
    nextRound();
  }
});

desistBtn.addEventListener('click', () => {
  endGame('Você desistiu da partida.');
});

saveBtn.addEventListener('click', async () => {
  try {
    const res = await fetch('/api/scores', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: state.user.fullName,
        code: state.user.code,
        points: state.points
      })
    });

    const data = await res.json();
    if (!res.ok) {
      statusEl.textContent = data.error || 'Erro ao salvar pontuação.';
      return;
    }

    statusEl.textContent = data.message;
    saveBtn.disabled = true;
    await fetchRankings();
  } catch (_err) {
    statusEl.textContent = 'Não foi possível salvar no momento.';
  }
});

fetchRankings();
