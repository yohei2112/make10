(() => {
  "use strict";

  const WIDTH = 5;
  const HEIGHT = 5;
  const ROWS = HEIGHT * 2;
  const TYPES = 6;
  const GAME_SECONDS = 30;
  const PANEL_SIZE = 100;
  const CENTER_X = 270;
  const CENTER_Y = 533;
  const canvas = document.querySelector("#game");
  const ctx = canvas.getContext("2d");
  const asset = (name) => `../Resources/L/${name}.png`;
  const images = {};
  const sounds = {
    move: new Audio("../Resources/move_panel.wav"),
    drop: new Audio("../Resources/drop_panel.wav"),
    delete: new Audio("../Resources/delete_panel.wav"),
  };
  let soundEnabled = localStorage.getItem("make10-sound") !== "false";
  let screen = "title";
  let overlay = "";
  let field = [];
  let remaining = GAME_SECONDS;
  let countdown = 3;
  let previousFrame = 0;
  let pointerCell = null;
  let pointerPosition = null;
  let dragging = false;
  let resolving = false;
  let highlighted = [];
  let highlightAt = 0;
  let chainCombo = 0;
  let totalCombo = 0;
  let maxCombo = 0;
  let deletedTotal = 0;
  let timerBonus = 0;
  let lastResult = null;
  let bestScore = Number(localStorage.getItem("make10-best") || 0);

  const loadImage = (key, file) => {
    const image = new Image();
    image.src = asset(file);
    images[key] = image;
  };
  loadImage("background", "background");
  loadImage("title", "title");
  loadImage("titleBack", "title_menu_back");
  loadImage("howto", "howtoplay");
  loadImage("config", "config_back");
  loadImage("close", "close_button");
  loadImage("soundOn", "sound_toggle_on");
  loadImage("soundOff", "sound_toggle_off");
  loadImage("result", "result_back");
  loadImage("play", "play_button");
  for (let value = 0; value <= TYPES; value++) {
    loadImage(`panel${value}`, `panel_${value}`);
  }

  function drawImage(key, x, y, width, height, alpha = 1) {
    const image = images[key];
    if (!image || !image.complete || !image.naturalWidth) return;
    ctx.globalAlpha = alpha;
    ctx.drawImage(image, x, y, width, height);
    ctx.globalAlpha = 1;
  }

  function drawBackground() {
    drawImage("background", 0, 0, canvas.width, canvas.height);
    if (!images.background || !images.background.complete) {
      ctx.fillStyle = "#5aa8f5";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
  }

  function label(text, x, y, size, color = "#000", align = "center", weight = "bold") {
    ctx.fillStyle = color;
    ctx.font = `${weight} ${size}px Arial, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillText(text, x, y);
  }

  function button(text, x, y, width, height, fontSize = 34) {
    ctx.fillStyle = "#ffffa6";
    ctx.strokeStyle = "#111";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 16);
    ctx.fill();
    ctx.stroke();
    label(text, x + width / 2, y + height / 2, fontSize);
  }

  function randomPanel() {
    return Math.floor(Math.random() * TYPES) + 1;
  }

  function makeField() {
    field = Array.from({ length: WIDTH }, () =>
      Array.from({ length: ROWS }, randomPanel)
    );
    let safety = 0;
    while (safety++ < 100) {
      const matches = findMatches();
      if (!matches.cells.length) break;
      removeAndDrop(matches.cells);
    }
  }

  function findMatches() {
    const visited = Array.from({ length: WIDTH }, () => Array(HEIGHT).fill(false));
    const cells = [];
    const counts = Array(TYPES + 1).fill(0);
    for (let x = 0; x < WIDTH; x++) {
      for (let y = 0; y < HEIGHT; y++) {
        const value = field[x][y];
        if (visited[x][y]) continue;
        const group = [];
        const stack = [[x, y]];
        visited[x][y] = true;
        while (stack.length) {
          const [currentX, currentY] = stack.pop();
          group.push([currentX, currentY]);
          for (const [nextX, nextY] of [
            [currentX + 1, currentY],
            [currentX - 1, currentY],
            [currentX, currentY + 1],
            [currentX, currentY - 1],
          ]) {
            if (
              nextX >= 0 && nextX < WIDTH &&
              nextY >= 0 && nextY < HEIGHT &&
              !visited[nextX][nextY] &&
              field[nextX][nextY] === value
            ) {
              visited[nextX][nextY] = true;
              stack.push([nextX, nextY]);
            }
          }
        }
        if (group.length === value) {
          cells.push(...group);
          counts[value] += group.length;
        }
      }
    }
    let combo = 0;
    for (let value = 1; value <= TYPES; value++) {
      combo += Math.floor(counts[value] / value);
    }
    return { cells, count: cells.length, combo };
  }

  function removeAndDrop(cells) {
    for (const [x, y] of cells) field[x][y] = 0;
    for (let x = 0; x < WIDTH; x++) {
      const remainingPanels = [];
      for (let y = 0; y < ROWS; y++) {
        if (field[x][y] !== 0) remainingPanels.push(field[x][y]);
      }
      while (remainingPanels.length < ROWS) remainingPanels.push(randomPanel());
      for (let y = 0; y < ROWS; y++) field[x][y] = remainingPanels[y];
    }
  }

  function startGame() {
    makeField();
    screen = "countdown";
    overlay = "";
    remaining = GAME_SECONDS;
    countdown = 3;
    totalCombo = 0;
    maxCombo = 0;
    deletedTotal = 0;
    chainCombo = 0;
    timerBonus = 0;
    lastResult = null;
    resolving = false;
  }

  function playSound(name) {
    if (!soundEnabled) return;
    const sound = sounds[name];
    sound.currentTime = 0;
    sound.play().catch((error) => console.warn(`Could not play ${name} sound`, error));
  }

  function resolveMove() {
    if (screen !== "playing" || resolving) return;
    resolving = true;
    chainCombo = 0;
    timerBonus = 0;
    resolveWave();
  }

  function resolveWave() {
    const result = findMatches();
    if (!result.cells.length) {
      if (timerBonus > 0) remaining += timerBonus;
      chainCombo = 0;
      resolving = false;
      highlighted = [];
      if (remaining <= 0) finishGame();
      return;
    }

    chainCombo += result.combo;
    totalCombo += result.combo;
    maxCombo = Math.max(maxCombo, chainCombo);
    deletedTotal += result.count;
    if (result.count > 14) timerBonus += 10;
    else if (result.count > 9) timerBonus += 5;
    if (result.combo > 2) timerBonus += (result.combo - 2) ** 2;
    highlighted = result.cells;
    highlightAt = performance.now();
    playSound("delete");
    setTimeout(() => {
      if (screen !== "playing") return;
      removeAndDrop(result.cells);
      playSound("drop");
      resolveWave();
    }, 220);
  }

  function finishGame() {
    if (screen === "result") return;
    screen = "result";
    resolving = false;
    highlighted = [];
    const score = totalCombo * maxCombo * deletedTotal;
    lastResult = { score, totalCombo, maxCombo, deletedTotal };
    bestScore = Math.max(bestScore, score);
    localStorage.setItem("make10-best", String(bestScore));
  }

  function drawTitle() {
    drawBackground();
    drawImage("title", 25, 65, 490, 245);
    drawImage("titleBack", 78, 482, 384, 276);
    button("PLAY", 126, 501, 288, 68, 34);
    button("あそびかた", 126, 584, 288, 68, 28);
    button("せってい", 126, 667, 288, 68, 28);
    label(`BEST ${bestScore}`, 270, 810, 22, "#fff");
  }

  function drawGame() {
    drawBackground();
    ctx.fillStyle = "rgba(255,255,255,.82)";
    ctx.fillRect(65, 41, 410, 87);
    label(`${Math.max(0, remaining).toFixed(1)}`, 270, 84, 64);
    label("ドラッグしてパネルを入れ替えよう", 270, 170, 20, "#fff");
    for (let x = 0; x < WIDTH; x++) {
      for (let y = 0; y < HEIGHT; y++) {
        const value = field[x][y];
        const px = CENTER_X + (x - 2) * PANEL_SIZE - PANEL_SIZE / 2;
        const py = 533 - (y - 2) * PANEL_SIZE - PANEL_SIZE / 2;
        if (dragging && sameCell(pointerCell, [x, y])) continue;
        const isHighlighted = highlighted.some(([hx, hy]) => hx === x && hy === y);
        const fading = isHighlighted ? Math.max(0, 1 - (performance.now() - highlightAt) / 220) : 1;
        drawImage(`panel${value}`, px, py, PANEL_SIZE, PANEL_SIZE, fading);
      }
    }
    if (dragging && pointerCell && pointerPosition) {
      const [x, y] = pointerCell;
      const offset = PANEL_SIZE / 3;
      drawImage(
        `panel${field[x][y]}`,
        pointerPosition.x - PANEL_SIZE / 2 + offset,
        pointerPosition.y - PANEL_SIZE / 2 - offset,
        PANEL_SIZE,
        PANEL_SIZE,
        0.75
      );
    }
    if (chainCombo > 0 && resolving) {
      label(`${chainCombo} COMBO`, 270, 758, 30, "#fff");
    }
    if (screen === "countdown") {
      ctx.fillStyle = "rgba(0,0,0,.24)";
      ctx.fillRect(0, 0, 540, 888);
      label(String(Math.max(1, Math.ceil(countdown))), 270, 440, 104, "#fff");
    }
  }

  function drawResult() {
    drawBackground();
    drawImage("result", 35, 155, 470, 546);
    label(String(lastResult.score), 270, 339, 50, "#111");
    label(`合計コンボ  ${lastResult.totalCombo}`, 270, 442, 25);
    label(`最大コンボ  ${lastResult.maxCombo}`, 270, 493, 25);
    label(`消したパネル  ${lastResult.deletedTotal}`, 270, 544, 25);
    label(`BEST ${bestScore}`, 270, 617, 23, "#333");
    drawImage("play", 195, 712, 150, 88);
    label("もう一度", 270, 797, 24, "#fff");
    button("タイトル", 193, 818, 154, 52, 22);
  }

  function drawOverlay() {
    if (overlay === "howto") {
      drawImage("howto", 0, 0, 540, 888);
      drawImage("close", 464, 24, 52, 52);
    } else if (overlay === "config") {
      drawImage("config", 0, 0, 540, 888);
      drawImage("close", 462, 180, 52, 52);
      drawImage(soundEnabled ? "soundOn" : "soundOff", 185, 390, 170, 120);
      label(soundEnabled ? "サウンド ON" : "サウンド OFF", 270, 550, 27);
    }
  }

  function render(now) {
    const dt = Math.min((now - previousFrame) / 1000 || 0, 0.1);
    previousFrame = now;
    if (screen === "countdown") {
      countdown -= dt;
      if (countdown <= 0) screen = "playing";
    } else if (screen === "playing" && !resolving) {
      remaining -= dt;
      if (remaining <= 0 && !dragging) {
        remaining = 0;
        finishGame();
      }
    }
    if (screen === "title") drawTitle();
    else if (screen === "result") drawResult();
    else drawGame();
    if (overlay) drawOverlay();
    requestAnimationFrame(render);
  }

  function canvasPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * canvas.width / rect.width,
      y: (event.clientY - rect.top) * canvas.height / rect.height,
    };
  }

  function panelAt(point) {
    const x = Math.floor((point.x - 20) / PANEL_SIZE);
    const y = Math.floor((783 - point.y) / PANEL_SIZE);
    if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) return null;
    return [x, y];
  }

  function sameCell(first, second) {
    return first && second && first[0] === second[0] && first[1] === second[1];
  }

  canvas.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    const point = canvasPoint(event);
    if (overlay) {
      if (
        point.x > 435 && point.x < 540 &&
        ((overlay === "howto" && point.y < 100) || (overlay === "config" && point.y > 140 && point.y < 260))
      ) {
        overlay = "";
      } else if (overlay === "config" && point.y > 330 && point.y < 590) {
        soundEnabled = !soundEnabled;
        localStorage.setItem("make10-sound", String(soundEnabled));
      }
      return;
    }
    if (screen === "title") {
      if (point.y > 490 && point.y < 578) startGame();
      else if (point.y >= 578 && point.y < 660) overlay = "howto";
      else if (point.y >= 660 && point.y < 746) overlay = "config";
      return;
    }
    if (screen === "result") {
      if (point.y > 814) {
        screen = "title";
      } else if (point.y > 690) {
        startGame();
      }
      return;
    }
    if (screen !== "playing" || resolving) return;
    pointerCell = panelAt(point);
    dragging = pointerCell !== null;
    pointerPosition = point;
  });

  canvas.addEventListener("pointermove", (event) => {
    if (!dragging || screen !== "playing" || resolving) return;
    pointerPosition = canvasPoint(event);
    const target = panelAt(pointerPosition);
    if (!target || sameCell(pointerCell, target)) return;
    const [x1, y1] = pointerCell;
    const [x2, y2] = target;
    [field[x1][y1], field[x2][y2]] = [field[x2][y2], field[x1][y1]];
    pointerCell = target;
    playSound("move");
  });

  function endPointer(event) {
    if (!dragging) return;
    event.preventDefault();
    dragging = false;
    pointerCell = null;
    pointerPosition = null;
    resolveMove();
  }
  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);

  requestAnimationFrame(render);
})();
