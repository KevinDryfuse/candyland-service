// Line chart of one game: the position of every player after each round.
// The page gives the game as JSON in #game-data.
(function () {
  'use strict';

  const dataElement = document.getElementById('game-data');
  const holder = document.getElementById('chart');
  if (!dataElement || !holder) {
    return;
  }

  const game = JSON.parse(dataElement.textContent);
  const SVG_NS = 'http://www.w3.org/2000/svg';
  // positions[seat][round] is the position of the seat after that round. Round 0 is the start.
  const positions = game.positions_by_round;
  const ROUNDS = game.rounds;
  // The finish is the position after the last space.
  const FINISH = game.spaces.length;
  const Y_TICKS = [0, 50, 100];
  const X_STEPS = [1, 2, 5, 10, 20, 50];
  // The smallest distance in pixels between two names at the line ends.
  const LABEL_GAP = 21;

  // Seats in the order to draw them. The winner is last, so its line is on top.
  const seats = game.players.map(function (name, seat) { return seat; });
  seats.sort(function (a, b) {
    return (a === game.winning_seat) - (b === game.winning_seat);
  });

  let chart = null;
  let plot = null;
  let hover = null;
  let hoverDots = [];
  let tip = null;
  let lastWidth = 0;
  // shownRound is the round that the crosshair shows. null means no crosshair.
  let shownRound = null;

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

  function html(name, className, parent, text) {
    const element = document.createElement(name);
    element.className = className;
    if (text !== undefined) {
      element.textContent = text;
    }
    parent.appendChild(element);
    return element;
  }

  function x(round) {
    return plot.left + ((plot.right - plot.left) * round) / ROUNDS;
  }

  function y(position) {
    return plot.bottom - ((plot.bottom - plot.top) * position) / FINISH;
  }

  function seatClass(seat) {
    return seat === game.winning_seat ? ' winner' : '';
  }

  function getPositionText(position) {
    return position >= FINISH ? 'Finish' : String(position);
  }

  // Cut the text of a label until it fits the width.
  function fit(label, text, width) {
    label.textContent = text;
    let length = text.length;
    while (length > 1 && label.getComputedTextLength() > width) {
      length -= 1;
      label.textContent = text.slice(0, length).trim() + '\u2026';
    }
  }

  // Return the width in pixels of the widest name.
  function getNameWidth() {
    const probe = svg('text', { class: 'label-name' }, chart);
    let widest = 0;
    game.players.forEach(function (name) {
      probe.textContent = name;
      widest = Math.max(widest, probe.getComputedTextLength());
    });
    chart.removeChild(probe);
    return Math.ceil(widest) + 2;
  }

  // Names at the line ends must not overlap. Move them apart and keep them inside the plot.
  function getLabelPoints() {
    const labels = seats.map(function (seat) {
      const end = y(positions[seat][ROUNDS]);
      return { seat: seat, end: end, y: end };
    });
    labels.sort(function (a, b) { return a.end - b.end || a.seat - b.seat; });
    for (let i = 1; i < labels.length; i++) {
      labels[i].y = Math.max(labels[i].y, labels[i - 1].y + LABEL_GAP);
    }
    const last = labels[labels.length - 1];
    last.y = Math.min(last.y, plot.bottom);
    for (let i = labels.length - 2; i >= 0; i--) {
      labels[i].y = Math.min(labels[i].y, labels[i + 1].y - LABEL_GAP);
    }
    return labels;
  }

  function drawAxes() {
    Y_TICKS.forEach(function (tick) {
      svg('line', { x1: plot.left, x2: plot.right, y1: y(tick), y2: y(tick), class: 'grid-line' }, chart);
      svg('text', { x: plot.left - 10, y: y(tick), class: 'tick', 'text-anchor': 'end', 'dominant-baseline': 'central' }, chart)
        .textContent = tick;
    });

    // The finish is a reference line, not a grid line.
    svg('line', { x1: plot.left, x2: plot.right, y1: y(FINISH), y2: y(FINISH), class: 'reference' }, chart);
    svg('text', { x: plot.left - 10, y: y(FINISH), class: 'tick', 'text-anchor': 'end', 'dominant-baseline': 'central' }, chart)
      .textContent = FINISH;
    svg('text', { x: plot.left, y: y(FINISH) - 9, class: 'tick strong' }, chart).textContent = 'Finish';

    // Show a number for some rounds. A long game shows fewer.
    const most = (plot.right - plot.left) / 44;
    const step = X_STEPS.find(function (size) { return ROUNDS / size <= most; }) || 100;
    for (let round = 0; round <= ROUNDS; round += step) {
      svg('text', { x: x(round), y: plot.bottom + 20, class: 'tick', 'text-anchor': 'middle' }, chart)
        .textContent = round;
    }
    svg('text', { x: (plot.left + plot.right) / 2, y: plot.bottom + 40, class: 'tick', 'text-anchor': 'middle' }, chart)
      .textContent = 'Round';
  }

  function drawLines() {
    seats.forEach(function (seat) {
      const points = positions[seat].map(function (position, round) {
        return x(round).toFixed(1) + ' ' + y(position).toFixed(1);
      });
      svg('path', { d: 'M' + points.join('L'), class: 'series' + seatClass(seat) }, chart);
    });
  }

  // Each line ends in a dot, the piece of the seat and the name of the player.
  // A narrow chart has no room for the names. nameWidth is then 0 and drawLegend shows them.
  function drawLabels(nameWidth) {
    getLabelPoints().forEach(function (label) {
      const seat = label.seat;
      if (Math.abs(label.y - label.end) > 1) {
        // The name moved away from its line. Join them with a thin line.
        svg('path', {
          d: 'M' + (plot.right + 6) + ' ' + label.end + 'L' + (plot.right + 13) + ' ' + label.y,
          class: 'leader',
        }, chart);
      }
      svg('circle', { cx: plot.right + 24, cy: label.y, r: 8, class: 'label-piece' }, chart);
      svg('text', {
        x: plot.right + 24, y: label.y, class: 'label-number', 'text-anchor': 'middle', 'dominant-baseline': 'central',
      }, chart).textContent = seat + 1;
      if (nameWidth > 0) {
        const name = svg('text', {
          x: plot.right + 38, y: label.y, class: 'label-name' + seatClass(seat), 'dominant-baseline': 'central',
        }, chart);
        fit(name, game.players[seat], nameWidth);
      }
    });
    seats.forEach(function (seat) {
      svg('circle', { cx: x(ROUNDS), cy: y(positions[seat][ROUNDS]), r: 5, class: 'dot' + seatClass(seat) }, chart);
    });
  }

  // Show the piece and the name of every player under the chart.
  function drawLegend() {
    const legend = html('ul', 'chart-legend', holder);
    game.players.forEach(function (name, seat) {
      const item = html('li', '', legend);
      html('span', 'piece small', item, seat + 1);
      html('span', '', item, name);
    });
  }

  // The crosshair marks one round. It has a dot on every line.
  function drawHover() {
    hover = svg('g', { class: 'hover', visibility: 'hidden' }, chart);
    svg('line', { y1: plot.top, y2: plot.bottom, class: 'crosshair' }, hover);
    hoverDots = [];
    seats.forEach(function (seat) {
      hoverDots[seat] = svg('circle', { r: 5, class: 'dot' + seatClass(seat) }, hover);
    });
  }

  function getLabel() {
    return 'Line chart: the position of ' + game.players.join(', ') + ' after each of the ' + ROUNDS + ' rounds. ' +
      game.players[game.winning_seat] + ' reaches the finish. ' +
      'Use the left and right arrow keys to read one round.';
  }

  function draw() {
    const width = holder.clientWidth;
    if (width === 0) {
      return;
    }
    lastWidth = width;
    const height = width < 520 ? 270 : 340;

    holder.textContent = '';
    chart = svg('svg', {
      viewBox: '0 0 ' + width + ' ' + height,
      width: width,
      height: height,
      class: 'chart',
      role: 'img',
      tabindex: 0,
      'aria-label': getLabel(),
    }, holder);
    // The names at the line ends need room on the right. A long name gets cut.
    const narrow = width < 520;
    const nameWidth = narrow ? 0 : Math.min(getNameWidth(), 150);
    plot = { left: 38, right: width - (narrow ? 36 : 40) - nameWidth, top: 30, bottom: height - 50 };
    drawAxes();
    drawLines();
    drawLabels(nameWidth);
    drawHover();
    // This area takes the pointer. It is wider than the plot, so the first and last rounds are easy to hit.
    const hit = svg('rect', {
      x: plot.left - 12, y: plot.top - 12, width: plot.right - plot.left + 24, height: plot.bottom - plot.top + 24,
      class: 'hit',
    }, chart);
    if (narrow) {
      drawLegend();
    }
    tip = html('div', 'chart-tip', holder);
    tip.setAttribute('role', 'status');
    tip.hidden = true;

    hit.addEventListener('pointermove', onPointer);
    hit.addEventListener('pointerdown', onPointer);
    hit.addEventListener('pointerleave', function (event) {
      // A touch leaves when the finger lifts. The numbers then stay.
      if (event.pointerType === 'mouse') {
        showRound(null);
      }
    });
    chart.addEventListener('focus', function () {
      // Keyboard focus shows the same numbers as the pointer.
      if (shownRound === null && chart.matches(':focus-visible')) {
        showRound(ROUNDS);
      }
    });
    chart.addEventListener('blur', function () { showRound(null); });
    chart.addEventListener('keydown', onKey);
    shownRound = null;
  }

  // Interaction

  function onPointer(event) {
    const box = chart.getBoundingClientRect();
    const part = (event.clientX - box.left - plot.left) / (plot.right - plot.left);
    const round = Math.max(0, Math.min(ROUNDS, Math.round(part * ROUNDS)));
    showRound(round, event.clientY - box.top);
  }

  function onKey(event) {
    const steps = { ArrowLeft: -1, ArrowRight: 1, Home: -ROUNDS, End: ROUNDS };
    if (event.key === 'Escape') {
      showRound(null);
      return;
    }
    if (!(event.key in steps) || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    // The arrow keys also step the replay. Keep them here while the chart has focus.
    event.preventDefault();
    event.stopPropagation();
    const from = shownRound === null ? ROUNDS : shownRound;
    showRound(Math.max(0, Math.min(ROUNDS, from + steps[event.key])));
  }

  // Show the crosshair and the numbers for one round. pointerY puts the numbers beside the pointer.
  function showRound(round, pointerY) {
    shownRound = round;
    if (round === null) {
      hover.setAttribute('visibility', 'hidden');
      tip.hidden = true;
      return;
    }
    hover.setAttribute('visibility', 'visible');
    const line = hover.querySelector('.crosshair');
    line.setAttribute('x1', x(round));
    line.setAttribute('x2', x(round));
    seats.forEach(function (seat) {
      hoverDots[seat].setAttribute('cx', x(round));
      hoverDots[seat].setAttribute('cy', y(positions[seat][round]));
    });

    // The names come from the URL. textContent keeps them as text.
    tip.textContent = '';
    html('p', 'tip-title', tip, round === 0 ? 'Start' : 'Round ' + round);
    const order = seats.slice().sort(function (a, b) {
      return positions[b][round] - positions[a][round] || a - b;
    });
    order.forEach(function (seat) {
      const row = html('p', 'tip-row', tip);
      html('i', 'tip-key' + seatClass(seat), row);
      html('b', 'tip-value', row, getPositionText(positions[seat][round]));
      html('span', 'tip-name', row, game.players[seat]);
    });
    tip.hidden = false;

    // Put the numbers beside the crosshair, on the side that has room.
    const gap = 14;
    let left = x(round) + gap;
    if (left + tip.offsetWidth > lastWidth) {
      left = x(round) - gap - tip.offsetWidth;
    }
    const middle = pointerY === undefined ? (plot.top + plot.bottom) / 2 : pointerY;
    const top = Math.max(0, Math.min(plot.bottom - tip.offsetHeight, middle - tip.offsetHeight / 2));
    tip.style.left = Math.max(0, left) + 'px';
    tip.style.top = top + 'px';
  }

  // A touch outside the chart hides the numbers.
  document.addEventListener('pointerdown', function (event) {
    if (shownRound !== null && !holder.contains(event.target)) {
      showRound(null);
    }
  });

  draw();
  // The width of a name depends on the font. Draw again when the font is ready.
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(draw);
  }
  if (window.ResizeObserver) {
    new ResizeObserver(function () {
      requestAnimationFrame(function () {
        if (holder.clientWidth !== lastWidth) {
          draw();
        }
      });
    }).observe(holder);
  } else {
    window.addEventListener('resize', draw);
  }
})();
