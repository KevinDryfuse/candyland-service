// Replay of one game.
// The page gives the game as JSON in #game-data: the players, the spaces and the log.
(function () {
  'use strict';

  const dataElement = document.getElementById('game-data');
  const root = document.getElementById('replay');
  if (!dataElement || !root) {
    return;
  }

  const game = JSON.parse(dataElement.textContent);
  const SVG_NS = 'http://www.w3.org/2000/svg';
  // A position is an index into game.spaces. Position SPACES is the finish.
  const SPACES = game.spaces.length;
  const TOTAL = game.log.length;

  // The track is drawn in units. One cell is CELL units wide.
  const CELL = 40;
  const GAP = 4;
  const PITCH = CELL + GAP;
  const EDGE = 3;

  const SPEEDS = [1, 2, 4, 8];
  // Times in milliseconds at speed 1.
  const WALK_BASE = 260;
  const WALK_PER_CELL = 45;
  const WALK_MAX = 900;
  const SKIP_AHEAD_TIME = 650;
  const CHARACTER_TIME = 750;
  const SKIPPED_TIME = 600;
  const SETTLE_TIME = 160;
  const PAUSE_TIME = 420;
  // The page scrolls to the replay before a watched move starts.
  const WATCH_TIME = 700;

  // The page shows each character space as one of these shapes.
  const SHAPE_NAMES = ['circle', 'triangle', 'diamond', 'star', 'hexagon', 'plus'];
  const SHAPES = [
    'M0 -1A1 1 0 1 0 0 1A1 1 0 1 0 0 -1Z',
    'M0 -1L1.1 0.85L-1.1 0.85Z',
    'M0 -1.15L1.15 0L0 1.15L-1.15 0Z',
    getStarPath(5, 1.2, 0.5),
    'M-0.58 -1L0.58 -1L1.15 0L0.58 1L-0.58 1L-1.15 0Z',
    'M-0.36 -1H0.36V-0.36H1V0.36H0.36V1H-0.36V0.36H-1V-0.36H-0.36Z',
  ];

  // shapeOf[position] is the shape of the character space at that position.
  const shapeOf = {};
  game.spaces.forEach(function (space, position) {
    if (space.type === 'character') {
      shapeOf[position] = Object.keys(shapeOf).length % SHAPES.length;
    }
  });

  // states[n] holds the position of every seat after n moves.
  const states = [game.players.map(function () { return 0; })];
  game.log.forEach(function (move) {
    const next = states[states.length - 1].slice();
    next[move.seat] = move.to;
    states.push(next);
  });

  const holder = root.querySelector('.track-holder');
  const face = root.querySelector('.card-face');
  const nowKicker = root.querySelector('.now-kicker');
  const nowLine = root.querySelector('.now-line');
  const toggleButton = root.querySelector('[data-action="toggle"]');
  const backButton = root.querySelector('[data-action="back"]');
  const nextButton = root.querySelector('[data-action="next"]');
  const speedButton = root.querySelector('[data-action="speed"]');
  const speedValue = root.querySelector('.speed-value');
  const endButton = root.querySelector('[data-action="end"]');
  const scrub = root.querySelector('.scrub');
  const moveCount = root.querySelector('.move-count');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  let layout = null;
  let pawns = [];
  // current[seat] is where the pawn of that seat is drawn now.
  let current = [];
  // index is the number of moves shown. The game is over at TOTAL.
  let index = TOTAL;
  let playing = false;
  let watched = false;
  let speed = 2;
  // token changes when the animation in progress must stop.
  let token = 0;
  // running is true while a run loop owns the token.
  let running = false;
  let lastWidth = 0;

  function getStarPath(points, outer, inner) {
    const parts = [];
    for (let i = 0; i < points * 2; i++) {
      const radius = i % 2 === 0 ? outer : inner;
      const angle = (Math.PI * i) / points;
      parts.push((radius * Math.sin(angle)).toFixed(3) + ' ' + (-radius * Math.cos(angle)).toFixed(3));
    }
    return 'M' + parts.join('L') + 'Z';
  }

  function svg(name, attributes, parent) {
    const element = document.createElementNS(SVG_NS, name);
    Object.keys(attributes || {}).forEach(function (key) {
      element.setAttribute(key, attributes[key]);
    });
    if (parent) {
      parent.appendChild(element);
    }
    return element;
  }

  // Layout

  function getColumns(width) {
    if (width >= 900) {
      return 22;
    }
    if (width >= 560) {
      return 18;
    }
    return 13;
  }

  // The track winds back and forth. Each pass is one row of cells and one cell that leads down to the next row.
  function getLayout(width) {
    const columns = getColumns(width);
    const unitsWide = columns * PITCH - GAP + 2 * EDGE;
    // scale is the number of pixels in one unit.
    const scale = width / unitsWide;
    // Text and pawns have a smallest size in pixels. Small screens need that.
    const labelSize = Math.max(11, 11.5 / scale);
    const pawnRadius = Math.max(12.5, 9 / scale);
    const top = labelSize + 9;
    const cells = [];
    let rows = 0;
    for (let position = 0; position <= SPACES; position++) {
      const pass = Math.floor(position / (columns + 1));
      const step = position % (columns + 1);
      const forward = pass % 2 === 0;
      let column;
      let row;
      if (step < columns) {
        row = 2 * pass;
        column = forward ? step : columns - 1 - step;
      } else {
        row = 2 * pass + 1;
        column = forward ? columns - 1 : 0;
      }
      rows = Math.max(rows, row + 1);
      cells.push({
        column: column,
        row: row,
        x: EDGE + column * PITCH + CELL / 2,
        y: top + row * PITCH + CELL / 2,
      });
    }
    return {
      columns: columns,
      cells: cells,
      scale: scale,
      labelSize: labelSize,
      pawnRadius: pawnRadius,
      width: unitsWide,
      height: top + rows * PITCH - GAP + EDGE,
    };
  }

  // True when the cell that leads down from this row sits between the two columns.
  function hasCellBetween(row, columnA, columnB) {
    return layout.cells.some(function (cell) {
      return cell.row === row && cell.column >= Math.min(columnA, columnB) && cell.column <= Math.max(columnA, columnB);
    });
  }

  // A skip_ahead is drawn as a curve from one cell to another. The pawn follows the same curve.
  function getCurve(from, to) {
    const a = layout.cells[from];
    const b = layout.cells[to];
    const middleX = (a.x + b.x) / 2;
    const middleY = (a.y + b.y) / 2;
    let controlX;
    let controlY;
    if (a.row === b.row) {
      // Bend the curve into the row above or below. Pick the side with no cell in the way.
      const up = a.row > 0 && !hasCellBetween(a.row - 1, a.column, b.column);
      controlX = middleX;
      controlY = middleY + (up ? -1 : 1) * PITCH * 1.7;
    } else {
      // Bend the curve to one side.
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      const bend = Math.min(length * 0.2, PITCH * 2);
      controlX = middleX - ((b.y - a.y) / length) * bend;
      controlY = middleY + ((b.x - a.x) / length) * bend;
    }
    return { a: a, b: b, controlX: controlX, controlY: controlY };
  }

  function getCurvePoints(curve) {
    const points = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      const u = 1 - t;
      points.push({
        x: u * u * curve.a.x + 2 * u * t * curve.controlX + t * t * curve.b.x,
        y: u * u * curve.a.y + 2 * u * t * curve.controlY + t * t * curve.b.y,
      });
    }
    return points;
  }

  // Drawing

  function drawShape(parent, shape, x, y, size, className) {
    return svg('path', {
      d: SHAPES[shape],
      transform: 'translate(' + x + ' ' + y + ') scale(' + size + ')',
      class: className,
    }, parent);
  }

  function drawSpace(parent, position) {
    const cell = layout.cells[position];
    const x = cell.x - CELL / 2;
    const y = cell.y - CELL / 2;
    if (position === SPACES) {
      // The finish: a light cell with a checker pattern.
      svg('rect', { x: x, y: y, width: CELL, height: CELL, rx: 8, class: 'space finish' }, parent);
      svg('rect', { x: cell.x - 10, y: cell.y - 10, width: 10, height: 10, class: 'mark' }, parent);
      svg('rect', { x: cell.x, y: cell.y, width: 10, height: 10, class: 'mark' }, parent);
      return;
    }
    const space = game.spaces[position];
    if (space.type === 'character') {
      svg('rect', { x: x + 1, y: y + 1, width: CELL - 2, height: CELL - 2, rx: 8, class: 'space character' }, parent);
      drawShape(parent, shapeOf[position], cell.x, cell.y, 10, 'shape');
      return;
    }
    svg('rect', { x: x, y: y, width: CELL, height: CELL, rx: 8, class: 'space ' + space.color }, parent);
    if (space.lose_a_turn) {
      // Two bars, like a pause button.
      svg('rect', { x: cell.x - 8, y: cell.y - 9, width: 6, height: 18, rx: 2, class: 'mark' }, parent);
      svg('rect', { x: cell.x + 2, y: cell.y - 9, width: 6, height: 18, rx: 2, class: 'mark' }, parent);
    }
    if (space.skip_ahead !== null) {
      // Two arrow heads.
      svg('path', { d: 'M-9 -8L-1 0L-9 8M1 -8L9 0L1 8', transform: 'translate(' + cell.x + ' ' + cell.y + ')', class: 'mark-line' }, parent);
    }
  }

  function drawTrack() {
    const width = holder.clientWidth;
    lastWidth = width;
    layout = getLayout(width);
    holder.textContent = '';
    const track = svg('svg', {
      viewBox: '0 0 ' + layout.width + ' ' + layout.height,
      class: 'track',
      role: 'img',
      'aria-label': 'The track: ' + SPACES + ' spaces from the start to the finish.',
    }, holder);

    const definitions = svg('defs', {}, track);
    const marker = svg('marker', {
      id: 'arrow-head', viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 5, markerHeight: 5, orient: 'auto',
    }, definitions);
    svg('path', { d: 'M0 0L10 5L0 10Z', class: 'arrow-head' }, marker);

    const spaces = svg('g', {}, track);
    for (let position = 0; position <= SPACES; position++) {
      drawSpace(spaces, position);
    }

    game.spaces.forEach(function (space, position) {
      if (space.skip_ahead !== null) {
        const curve = getCurve(position, position + space.skip_ahead);
        svg('path', {
          d: 'M' + curve.a.x + ' ' + curve.a.y + 'Q' + curve.controlX + ' ' + curve.controlY + ' ' + curve.b.x + ' ' + curve.b.y,
          class: 'skip-ahead',
          'marker-end': 'url(#arrow-head)',
        }, track);
      }
    });

    const start = layout.cells[0];
    const startLabel = svg('text', {
      x: start.x - CELL / 2, y: start.y - CELL / 2 - 7, class: 'track-label', 'font-size': layout.labelSize,
    }, track);
    startLabel.textContent = 'START';
    const finish = layout.cells[SPACES];
    const finishLabel = svg('text', {
      x: finish.x - CELL / 2 - 9, y: finish.y, class: 'track-label', 'font-size': layout.labelSize,
      'text-anchor': 'end', 'dominant-baseline': 'central',
    }, track);
    finishLabel.textContent = 'FINISH';

    const pawnLayer = svg('g', {}, track);
    pawns = game.players.map(function (name, seat) {
      const pawn = svg('g', { class: 'pawn' }, pawnLayer);
      svg('circle', { r: layout.pawnRadius }, pawn);
      const number = svg('text', { 'font-size': layout.pawnRadius * 1.15, 'text-anchor': 'middle', 'dominant-baseline': 'central' }, pawn);
      number.textContent = seat + 1;
      return pawn;
    });
    current = game.players.map(function () { return { x: 0, y: 0 }; });
  }

  // Pawns

  const OFFSETS = {
    1: [[0, 0]],
    2: [[-1, 0], [1, 0]],
    3: [[-1, -0.8], [1, -0.8], [0, 0.9]],
    4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  };

  // Pawns on the same space sit side by side.
  function getRestPoints(positions) {
    const spread = layout.pawnRadius * 0.72;
    return positions.map(function (position, seat) {
      const together = [];
      positions.forEach(function (other, otherSeat) {
        if (other === position) {
          together.push(otherSeat);
        }
      });
      const offset = OFFSETS[together.length][together.indexOf(seat)];
      const cell = layout.cells[position];
      return { x: cell.x + offset[0] * spread, y: cell.y + offset[1] * spread };
    });
  }

  function place(seat, x, y, size) {
    current[seat] = { x: x, y: y };
    pawns[seat].setAttribute('transform', 'translate(' + x.toFixed(2) + ' ' + y.toFixed(2) + ') scale(' + (size || 1).toFixed(3) + ')');
  }

  function setActive(seat) {
    pawns.forEach(function (pawn, pawnSeat) {
      pawn.classList.toggle('active', pawnSeat === seat);
      pawn.classList.remove('skipped');
    });
    if (seat !== null) {
      // The active pawn is drawn on top.
      pawns[seat].parentNode.appendChild(pawns[seat]);
    }
  }

  // The card and the words

  function describe(move) {
    if (move.skipped) {
      return 'Loses this turn. No card.';
    }
    const card = move.card;
    if (card.type === 'character') {
      const shape = SHAPE_NAMES[shapeOf[card.position]];
      if (move.to > move.from) {
        return 'Draws the ' + shape + ' card and jumps ahead to space ' + move.to + '.';
      }
      if (move.to < move.from) {
        return 'Draws the ' + shape + ' card and gets sent back to space ' + move.to + '.';
      }
      return 'Draws the ' + shape + ' card. Already standing on it.';
    }
    let drew = 'Draws ' + (card.color === 'orange' ? 'an ' : 'a ') + card.color;
    if (card.count === 2) {
      drew = 'Draws a double ' + card.color;
    }
    if (move.win) {
      return drew + ' and runs out of track. That is the game.';
    }
    if (move.hops.some(function (hop) { return hop.kind === 'skip_ahead'; })) {
      return drew + ', lands on a shortcut and skips ahead to space ' + move.to + '.';
    }
    if (move.lose_a_turn) {
      return drew + ' and moves to space ' + move.to + '. That space costs a turn.';
    }
    return drew + ' and moves to space ' + move.to + '.';
  }

  function renderFace(move) {
    face.textContent = '';
    if (!move || move.skipped) {
      face.className = 'card-face none';
      return;
    }
    const card = move.card;
    if (card.type === 'character') {
      face.className = 'card-face character';
      const picture = svg('svg', { viewBox: '-1.4 -1.4 2.8 2.8', 'aria-hidden': 'true' }, face);
      svg('path', { d: SHAPES[shapeOf[card.position]] }, picture);
      return;
    }
    face.className = 'card-face' + (card.count === 2 ? ' double' : '');
    for (let i = 0; i < card.count; i++) {
      const pip = document.createElement('i');
      pip.className = card.color;
      face.appendChild(pip);
    }
  }

  // Show the card and the words for one move. moveIndex -1 is the time before the first move.
  function renderNow(moveIndex) {
    nowKicker.textContent = '';
    if (moveIndex < 0) {
      renderFace(null);
      nowKicker.textContent = 'Ready';
      nowLine.textContent = 'Everybody is on the start space.';
      return;
    }
    const move = game.log[moveIndex];
    renderFace(move);
    const piece = document.createElement('span');
    piece.className = 'piece small';
    piece.textContent = move.seat + 1;
    const who = document.createElement('span');
    who.className = 'now-name';
    who.textContent = game.players[move.seat];
    const round = document.createElement('span');
    round.className = 'now-round';
    round.textContent = 'Round ' + move.round;
    nowKicker.appendChild(piece);
    nowKicker.appendChild(who);
    nowKicker.appendChild(round);
    nowLine.textContent = describe(move);
  }

  function renderControls() {
    let label = 'Play';
    if (playing) {
      label = 'Pause';
    } else if (index >= TOTAL) {
      label = watched ? 'Watch it again' : 'Watch the replay';
    }
    toggleButton.textContent = label;
    backButton.disabled = index <= 0;
    nextButton.disabled = index >= TOTAL;
    endButton.disabled = index >= TOTAL;
    speedValue.textContent = speed + '\u00d7';
    scrub.value = index;
    moveCount.textContent = 'Move ' + index + ' of ' + TOTAL;
    // A screen reader reads the words for a single step, not during play.
    nowLine.setAttribute('aria-live', playing ? 'off' : 'polite');
  }

  // Animation

  function ease(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  // Call draw with a value from 0 to 1 on every frame. Resolve false when another action stops it.
  function tween(duration, draw, myToken) {
    return new Promise(function (resolve) {
      if (reducedMotion.matches || duration <= 0) {
        draw(1);
        resolve(myToken === token);
        return;
      }
      const start = performance.now();
      function frame(now) {
        if (myToken !== token) {
          resolve(false);
          return;
        }
        const t = Math.min(1, Math.max(0, (now - start) / duration));
        draw(t);
        if (t < 1) {
          requestAnimationFrame(frame);
        } else {
          resolve(true);
        }
      }
      requestAnimationFrame(frame);
    });
  }

  function wait(time, myToken) {
    return new Promise(function (resolve) {
      setTimeout(function () { resolve(myToken === token); }, time);
    });
  }

  // Return the point at part t of a line through the points.
  function getPointAt(points, t) {
    const lengths = [0];
    for (let i = 1; i < points.length; i++) {
      lengths.push(lengths[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
    }
    const target = t * lengths[lengths.length - 1];
    for (let i = 1; i < points.length; i++) {
      if (target <= lengths[i]) {
        const part = lengths[i] === lengths[i - 1] ? 0 : (target - lengths[i - 1]) / (lengths[i] - lengths[i - 1]);
        return {
          x: points[i - 1].x + (points[i].x - points[i - 1].x) * part,
          y: points[i - 1].y + (points[i].y - points[i - 1].y) * part,
        };
      }
    }
    return points[points.length - 1];
  }

  function getHopPoints(hop) {
    if (hop.kind === 'skip_ahead') {
      return getCurvePoints(getCurve(hop.from, hop.to));
    }
    if (hop.kind === 'character') {
      return [layout.cells[hop.from], layout.cells[hop.to]];
    }
    // A walk goes through every cell on the way.
    const points = [];
    for (let position = hop.from; position <= hop.to; position++) {
      points.push(layout.cells[position]);
    }
    return points;
  }

  function getHopTime(hop) {
    if (hop.kind === 'skip_ahead') {
      return SKIP_AHEAD_TIME;
    }
    if (hop.kind === 'character') {
      return CHARACTER_TIME;
    }
    return Math.min(WALK_MAX, WALK_BASE + WALK_PER_CELL * (hop.to - hop.from));
  }

  // Move every pawn to its rest point for these positions.
  function settle(positions, time, myToken) {
    const from = current.slice();
    const to = getRestPoints(positions);
    return tween(time, function (t) {
      const eased = ease(t);
      to.forEach(function (point, seat) {
        place(seat, from[seat].x + (point.x - from[seat].x) * eased, from[seat].y + (point.y - from[seat].y) * eased);
      });
    }, myToken);
  }

  async function animateMove(moveIndex, myToken) {
    const move = game.log[moveIndex];
    renderNow(moveIndex);
    setActive(move.seat);
    if (move.skipped) {
      pawns[move.seat].classList.add('skipped');
      const stillMine = await wait(SKIPPED_TIME / speed, myToken);
      pawns[move.seat].classList.remove('skipped');
      return stillMine;
    }
    for (const hop of move.hops) {
      const points = getHopPoints(hop);
      // The pawn starts from the place where it is drawn now.
      points[0] = current[move.seat];
      const lift = hop.kind === 'character' ? 0.5 : 0;
      const done = await tween(getHopTime(hop) / speed, function (t) {
        const point = getPointAt(points, ease(t));
        place(move.seat, point.x, point.y, 1 + lift * Math.sin(Math.PI * t));
      }, myToken);
      if (!done) {
        return false;
      }
      if (reducedMotion.matches && !(await wait(SETTLE_TIME, myToken))) {
        return false;
      }
    }
    return settle(states[moveIndex + 1], SETTLE_TIME / speed, myToken);
  }

  // Show the game after `moves` moves, with no animation.
  function show(moves) {
    token += 1;
    running = false;
    index = Math.max(0, Math.min(TOTAL, moves));
    getRestPoints(states[index]).forEach(function (point, seat) {
      place(seat, point.x, point.y);
    });
    setActive(index > 0 ? game.log[index - 1].seat : null);
    renderNow(index - 1);
    renderControls();
  }

  // Play the moves one after the other. With single, play one move and stop.
  async function run(single) {
    if (running) {
      return;
    }
    running = true;
    const myToken = token;
    if (index === 0 && !single && !(await wait(PAUSE_TIME / speed, myToken))) {
      return;
    }
    while (index < TOTAL) {
      if (!(await animateMove(index, myToken))) {
        return;
      }
      index += 1;
      renderControls();
      if (single || !playing || index >= TOTAL) {
        break;
      }
      if (!(await wait(PAUSE_TIME / speed, myToken)) || !playing) {
        break;
      }
    }
    if (myToken === token) {
      running = false;
      playing = false;
      renderControls();
    }
  }

  // Controls

  function toggle() {
    if (playing) {
      // The move in progress finishes. Then the run loop stops.
      playing = false;
      renderControls();
      return;
    }
    if (index >= TOTAL) {
      show(0);
    }
    watched = true;
    playing = true;
    renderControls();
    run(false);
  }

  function back() {
    playing = false;
    // During a move, index is still the move before it.
    show(running ? index : index - 1);
  }

  function next() {
    playing = false;
    if (running) {
      show(index + 1);
    } else {
      renderControls();
      run(true);
    }
  }

  // Show the game before one move. Then play that move.
  function watch(moveIndex) {
    playing = false;
    show(moveIndex);
    root.scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth', block: 'start' });
    const myToken = token;
    setTimeout(function () {
      if (myToken === token && !running) {
        run(true);
      }
    }, WATCH_TIME);
  }

  toggleButton.addEventListener('click', toggle);
  backButton.addEventListener('click', back);
  nextButton.addEventListener('click', next);
  endButton.addEventListener('click', function () {
    playing = false;
    show(TOTAL);
  });
  speedButton.addEventListener('click', function () {
    speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    renderControls();
  });
  scrub.addEventListener('input', function () {
    playing = false;
    show(Number(scrub.value));
  });

  // A button with data-move plays that move. The page hides these buttons without the replay.
  document.querySelectorAll('[data-move]').forEach(function (button) {
    button.hidden = false;
    button.addEventListener('click', function () {
      watch(Number(button.dataset.move));
    });
  });

  document.addEventListener('keydown', function (event) {
    const tag = event.target.tagName;
    if (event.altKey || event.ctrlKey || event.metaKey || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      return;
    }
    if (event.key === 'ArrowRight') {
      next();
    } else if (event.key === 'ArrowLeft') {
      back();
    } else if (event.key === ' ' && tag !== 'BUTTON' && tag !== 'A') {
      event.preventDefault();
      toggle();
    }
  });

  // Draw the track again when the width changes. The number of columns depends on the width.
  function redraw() {
    if (holder.clientWidth === lastWidth || holder.clientWidth === 0) {
      return;
    }
    playing = false;
    drawTrack();
    show(index);
  }

  scrub.max = TOTAL;
  root.hidden = false;
  drawTrack();
  show(TOTAL);
  if (window.ResizeObserver) {
    new ResizeObserver(function () { requestAnimationFrame(redraw); }).observe(holder);
  } else {
    window.addEventListener('resize', redraw);
  }
})();
