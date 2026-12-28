// Many games: play them one batch at a time and draw the counts while they add up.
// The page gives the players and the number of games as JSON in #games-data.
(function () {
  'use strict';

  const dataElement = document.getElementById('games-data');
  if (!dataElement) {
    return;
  }

  const run = JSON.parse(dataElement.textContent);
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const TOTAL = run.games;
  const SEATS = run.players.length;
  // EVEN is the share in percent that each seat wins in a fair game.
  const EVEN = 100 / SEATS;

  // One request plays one batch. A batch aims for BATCH_TIME milliseconds.
  // The charts then change a few times each second.
  const BATCH_TIME = 160;
  const FIRST_BATCH = 1000;
  const MIN_BATCH = 200;

  const BAR = 22;
  const ROW = 54;
  const ROUNDS_HEIGHT = 284;
  const SHARE_STEPS = [0.5, 1, 2, 5, 10, 20, 25, 50];
  // The plot of the rounds shows this part of the games. The few longest games are off the plot.
  const SHOWN_PART = 0.999;

  const number = new Intl.NumberFormat('en-US');

  // counts adds up all the batches so far.
  const counts = {
    games: 0,
    // wins[seat] is the number of games that the seat won.
    wins: run.players.map(function () { return 0; }),
    // rounds[n] is the number of games that ended in round n.
    rounds: [],
    longest: null,
    shortest: null,
  };
  let batch = Math.min(FIRST_BATCH, run.max_batch);
  let playing = false;
  let failed = false;
  // time is the time in milliseconds that the batches took.
  let time = 0;

  const status = document.getElementById('status');
  const progress = document.getElementById('progress');
  const toggleButton = document.getElementById('toggle');
  const againLink = document.getElementById('again');
  const seatTable = document.getElementById('seat-table');
  const roundsTable = document.getElementById('rounds-table');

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

  function setText(id, text) {
    document.getElementById(id).textContent = text;
  }

  // Counts

  function add(statistics) {
    counts.games += statistics.games;
    statistics.wins.forEach(function (wins, seat) {
      counts.wins[seat] += wins;
    });
    statistics.rounds.forEach(function (pair) {
      counts.rounds[pair[0]] = (counts.rounds[pair[0]] || 0) + pair[1];
    });
    // The first game wins a tie. The batches come in the order of the games.
    if (!counts.longest || statistics.longest.rounds > counts.longest.rounds) {
      counts.longest = statistics.longest;
    }
    if (!counts.shortest || statistics.shortest.rounds < counts.shortest.rounds) {
      counts.shortest = statistics.shortest;
    }
  }

  // Return the share in percent of a number of games.
  function getShare(games) {
    return counts.games === 0 ? 0 : (100 * games) / counts.games;
  }

  // Return the round where this part of the games is over. 0.5 gives the median.
  function getRoundAt(part) {
    let games = 0;
    for (let rounds = 1; rounds < counts.rounds.length; rounds++) {
      games += counts.rounds[rounds] || 0;
      if (games >= counts.games * part) {
        return rounds;
      }
    }
    return counts.rounds.length - 1;
  }

  function formatShare(share, digits) {
    return share.toFixed(digits) + '%';
  }

  // A number on an axis has a decimal only when it needs one.
  function formatTick(share) {
    return Math.round(share * 10) / 10 + '%';
  }

  // Return the step between the numbers on an axis. The axis then has maxSteps steps at most.
  function getStep(most, maxSteps) {
    return SHARE_STEPS.find(function (step) { return most / step <= maxSteps; }) || 100;
  }

  // Charts

  // A chart has marks. A mark is one bar. The pointer and the keyboard show the numbers of one mark.
  function makeChart(id) {
    const holder = document.getElementById(id);
    const chart = {
      holder: holder,
      svg: svg('svg', { class: 'chart live', role: 'img', tabindex: 0 }, holder),
      tip: html('div', 'chart-tip', holder),
      marks: [],
      // shown is the index of the mark that shows its numbers. null means none.
      shown: null,
      width: 0,
    };
    chart.tip.setAttribute('role', 'status');
    chart.tip.hidden = true;

    function onPointer(event) {
      const box = chart.svg.getBoundingClientRect();
      const x = event.clientX - box.left;
      const y = event.clientY - box.top;
      const index = chart.marks.findIndex(function (mark) {
        return x >= mark.left && x < mark.right && y >= mark.top && y < mark.bottom;
      });
      showMark(chart, index === -1 ? null : index);
    }
    chart.svg.addEventListener('pointermove', onPointer);
    chart.svg.addEventListener('pointerdown', onPointer);
    chart.svg.addEventListener('pointerleave', function (event) {
      // A touch leaves when the finger lifts. The numbers then stay.
      if (event.pointerType === 'mouse') {
        showMark(chart, null);
      }
    });
    chart.svg.addEventListener('focus', function () {
      // Keyboard focus shows the same numbers as the pointer.
      if (chart.shown === null && chart.marks.length > 0 && chart.svg.matches(':focus-visible')) {
        showMark(chart, 0);
      }
    });
    chart.svg.addEventListener('blur', function () { showMark(chart, null); });
    chart.svg.addEventListener('keydown', function (event) {
      const last = chart.marks.length - 1;
      const steps = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1, Home: -last, End: last };
      if (event.key === 'Escape') {
        showMark(chart, null);
        return;
      }
      if (!(event.key in steps) || last < 0 || event.altKey || event.ctrlKey || event.metaKey) {
        return;
      }
      event.preventDefault();
      const from = chart.shown === null ? 0 : chart.shown;
      showMark(chart, Math.max(0, Math.min(last, from + steps[event.key])));
    });
    // A touch outside the chart hides the numbers.
    document.addEventListener('pointerdown', function (event) {
      if (chart.shown !== null && !holder.contains(event.target)) {
        showMark(chart, null);
      }
    });
    return chart;
  }

  // Start a new drawing of a chart. Return false when the page has no room for it yet.
  function startChart(chart, height, label) {
    const width = chart.holder.clientWidth;
    if (width === 0) {
      return false;
    }
    chart.width = width;
    chart.marks = [];
    chart.svg.textContent = '';
    chart.svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
    chart.svg.setAttribute('width', width);
    chart.svg.setAttribute('height', height);
    chart.svg.setAttribute('aria-label', label + ' Use the arrow keys to read one bar.');
    return true;
  }

  // Show the numbers of one mark beside it. The names come from the URL, so they go in as text.
  function showMark(chart, index) {
    if (index !== null && index >= chart.marks.length) {
      index = null;
    }
    chart.marks.forEach(function (mark, markIndex) {
      if (mark.element) {
        mark.element.classList.toggle('lift', markIndex === index);
      }
    });
    chart.shown = index;
    if (index === null) {
      chart.tip.hidden = true;
      return;
    }
    const mark = chart.marks[index];
    chart.tip.textContent = '';
    html('p', 'tip-title', chart.tip, mark.title);
    mark.rows.forEach(function (row) {
      const line = html('p', 'tip-row plain', chart.tip);
      html('b', 'tip-value', line, row[0]);
      html('span', 'tip-name', line, row[1]);
    });
    chart.tip.hidden = false;
    const gap = 12;
    let left = mark.x + gap;
    if (left + chart.tip.offsetWidth > chart.width) {
      left = mark.x - gap - chart.tip.offsetWidth;
    }
    const top = Math.max(0, mark.y - chart.tip.offsetHeight / 2);
    chart.tip.style.left = Math.max(0, left) + 'px';
    chart.tip.style.top = top + 'px';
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

  // A bar is square at the axis and round at the other end.
  function getBarPath(x, y, width, height) {
    const r = Math.min(4, width, height / 2);
    return 'M' + x + ' ' + y + 'h' + (width - r) + 'a' + r + ' ' + r + ' 0 0 1 ' + r + ' ' + r +
      'v' + (height - 2 * r) + 'a' + r + ' ' + r + ' 0 0 1 ' + -r + ' ' + r + 'H' + x + 'Z';
  }

  function getColumnPath(x, y, width, height) {
    const r = Math.min(4, width / 2, height);
    return 'M' + x + ' ' + (y + height) + 'v' + -(height - r) + 'a' + r + ' ' + r + ' 0 0 1 ' + r + ' ' + -r +
      'h' + (width - 2 * r) + 'a' + r + ' ' + r + ' 0 0 1 ' + r + ' ' + r + 'V' + (y + height) + 'Z';
  }

  // Wins by seat: one bar for each seat and a dashed line at the even split.
  function drawSeats(chart) {
    const top = 36;
    const bottom = top + SEATS * ROW;
    const label = 'Bar chart: the share of the games that each seat won, against an even split of ' +
      formatTick(EVEN) + '.';
    if (!startChart(chart, bottom + 32, label)) {
      return;
    }
    const nameWidth = chart.width < 420 ? 84 : 128;
    const left = 26 + nameWidth + 12;
    // The share at the end of a bar needs room on the right.
    const right = chart.width - 60;
    const shares = counts.wins.map(getShare);
    const most = Math.max.apply(null, shares.concat(EVEN));
    // A narrow chart has room for fewer numbers on the axis.
    const step = getStep(most, Math.max(2, Math.min(4, Math.floor((right - left) / 48))));
    const max = Math.ceil(most / step) * step;
    function x(share) {
      return left + ((right - left) * share) / max;
    }

    for (let tick = 0; tick <= max; tick += step) {
      svg('line', { x1: x(tick), x2: x(tick), y1: top - 6, y2: bottom, class: 'grid-line' }, chart.svg);
      svg('text', { x: x(tick), y: bottom + 20, class: 'tick', 'text-anchor': 'middle' }, chart.svg)
        .textContent = formatTick(tick);
    }

    run.players.forEach(function (name, seat) {
      const middle = top + ROW * seat + ROW / 2;
      svg('circle', { cx: 9, cy: middle, r: 9, class: 'label-piece' }, chart.svg);
      svg('text', { x: 9, y: middle, class: 'label-number', 'text-anchor': 'middle', 'dominant-baseline': 'central' }, chart.svg)
        .textContent = seat + 1;
      fit(svg('text', { x: 26, y: middle - 3, class: 'label-name strong' }, chart.svg), name, nameWidth);
      svg('text', { x: 26, y: middle + 13, class: 'tick' }, chart.svg).textContent = run.seat_labels[seat];

      let bar = null;
      if (counts.wins[seat] > 0) {
        // The seat that goes first has the accent color. The story is that seat.
        bar = svg('path', {
          d: getBarPath(left, middle - BAR / 2, Math.max(2, x(shares[seat]) - left), BAR),
          class: 'bar' + (seat === 0 ? ' accent' : ''),
        }, chart.svg);
      }
      chart.marks.push({
        left: 0, right: chart.width, top: middle - ROW / 2, bottom: middle + ROW / 2,
        x: x(shares[seat]), y: middle, element: bar,
        title: name + ', ' + run.seat_labels[seat].toLowerCase(),
        rows: [[formatShare(shares[seat], 2), 'of the games'], [number.format(counts.wins[seat]), 'wins']],
      });
    });

    // The even split is a reference line. It goes over the bars.
    svg('line', { x1: x(EVEN), x2: x(EVEN), y1: top - 10, y2: bottom, class: 'reference' }, chart.svg);
    svg('text', { x: x(EVEN), y: top - 18, class: 'tick strong', 'text-anchor': 'middle' }, chart.svg)
      .textContent = 'An even split, ' + formatTick(EVEN);

    // The share at the end of each bar goes on top of the line.
    if (counts.games > 0) {
      shares.forEach(function (share, seat) {
        svg('text', {
          x: x(share) + 8, y: top + ROW * seat + ROW / 2, class: 'bar-value', 'dominant-baseline': 'central',
        }, chart.svg).textContent = formatShare(share, 1);
      });
    }
  }

  // Rounds: one column for each round, with the share of the games that ended in it.
  function drawRounds(chart) {
    const height = ROUNDS_HEIGHT;
    const plot = { left: 44, right: chart.holder.clientWidth - 6, top: 36, bottom: height - 54 };
    const median = getRoundAt(0.5);
    const label = counts.games === 0 ? 'Column chart: the share of the games that ended in each round.' :
      'Column chart: the share of the games that ended in each round. Half are over by round ' + median +
      '. The longest ran ' + counts.longest.rounds + ' rounds.';
    if (!startChart(chart, height, label)) {
      return;
    }

    // The plot ends at a multiple of 5 rounds.
    const lastRound = Math.max(20, Math.ceil(getRoundAt(SHOWN_PART) / 5) * 5);
    const slot = (plot.right - plot.left) / lastRound;
    const columnWidth = Math.min(24, slot - (slot >= 6 ? 2 : 1));
    let most = 0;
    for (let rounds = 1; rounds <= lastRound; rounds++) {
      most = Math.max(most, getShare(counts.rounds[rounds] || 0));
    }
    // A chart with no games yet shows an axis to 8%.
    most = most || 8;
    const step = getStep(most, 5);
    const max = Math.ceil(most / step) * step;
    function x(rounds) {
      return plot.left + slot * (rounds - 0.5);
    }
    function y(share) {
      return plot.bottom - ((plot.bottom - plot.top) * share) / max;
    }

    for (let tick = 0; tick <= max; tick += step) {
      svg('line', { x1: plot.left, x2: plot.right, y1: y(tick), y2: y(tick), class: 'grid-line' }, chart.svg);
      svg('text', { x: plot.left - 10, y: y(tick), class: 'tick', 'text-anchor': 'end', 'dominant-baseline': 'central' }, chart.svg)
        .textContent = formatTick(tick);
    }
    // Show a number for round 1 and then for every 5, 10 or 20 rounds.
    const every = [5, 10, 20].find(function (size) { return slot * size >= 34; }) || 50;
    for (let rounds = 1; rounds <= lastRound; rounds = rounds === 1 ? every : rounds + every) {
      svg('text', { x: x(rounds), y: plot.bottom + 20, class: 'tick', 'text-anchor': 'middle' }, chart.svg)
        .textContent = rounds;
    }
    svg('text', { x: (plot.left + plot.right) / 2, y: plot.bottom + 42, class: 'tick', 'text-anchor': 'middle' }, chart.svg)
      .textContent = 'Rounds until somebody wins';

    for (let rounds = 1; rounds <= lastRound; rounds++) {
      const games = counts.rounds[rounds] || 0;
      let column = null;
      // A round with very few games still shows a line 1 pixel high.
      const columnHeight = games === 0 ? 0 : Math.max(1, plot.bottom - y(getShare(games)));
      if (games > 0) {
        column = svg('path', {
          d: getColumnPath(x(rounds) - columnWidth / 2, plot.bottom - columnHeight, columnWidth, columnHeight),
          class: 'bar accent',
        }, chart.svg);
      }
      chart.marks.push({
        left: x(rounds) - slot / 2, right: x(rounds) + slot / 2, top: 0, bottom: plot.bottom + 26,
        x: x(rounds), y: Math.max(40, plot.bottom - columnHeight), element: column,
        title: 'Round ' + rounds,
        rows: [[formatShare(getShare(games), 2), 'of the games'], [number.format(games), games === 1 ? 'game' : 'games']],
      });
    }
    if (counts.games === 0) {
      return;
    }

    // The median is a reference line at the end of its column. Its label sits over the line.
    const line = plot.left + slot * median;
    svg('line', { x1: line, x2: line, y1: plot.top - 12, y2: plot.bottom, class: 'reference' }, chart.svg);
    const medianLabel = svg('text', { y: plot.top - 20, class: 'tick strong', 'text-anchor': 'middle' }, chart.svg);
    medianLabel.textContent = 'Half are over by round ' + median;
    // Keep the label inside the chart.
    const half = medianLabel.getComputedTextLength() / 2;
    medianLabel.setAttribute('x', Math.max(half, Math.min(chart.width - half, line)));

    // Name the longest game over the tail, where the columns are low.
    const longestLabel = svg('text', { x: plot.right, y: y(max * 0.5), class: 'tick strong', 'text-anchor': 'end' }, chart.svg);
    longestLabel.textContent = 'The longest ran ' + counts.longest.rounds + ' rounds';
    // Remove the label when a column under it is too high. A narrow chart has no room for it.
    const labelLeft = plot.right - longestLabel.getComputedTextLength() - 8;
    let tallest = 0;
    for (let rounds = 1; rounds <= lastRound; rounds++) {
      if (x(rounds) + columnWidth / 2 >= labelLeft) {
        tallest = Math.max(tallest, getShare(counts.rounds[rounds] || 0));
      }
    }
    if (tallest > max * 0.4) {
      chart.svg.removeChild(longestLabel);
    }
  }

  // The page around the charts

  function renderStatus() {
    const complete = counts.games >= TOTAL;
    const seconds = time / 1000;
    if (failed) {
      status.textContent = 'The server stopped answering at ' + number.format(counts.games) + ' games.';
    } else if (complete) {
      status.textContent = 'All done in ' + (seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)) + ' seconds.';
    } else if (playing) {
      status.textContent = 'Played ' + number.format(counts.games) + ' so far.';
    } else {
      status.textContent = 'Stopped at ' + number.format(counts.games) + ' games.';
    }
    // A screen reader reads the status when the games stop, not after every batch.
    status.setAttribute('aria-live', playing ? 'off' : 'polite');
    progress.setAttribute('aria-valuenow', counts.games);
    progress.firstElementChild.style.width = (100 * counts.games) / TOTAL + '%';
    progress.classList.toggle('complete', complete);

    toggleButton.hidden = complete;
    toggleButton.textContent = playing ? 'Stop' : 'Keep going';
    // The main action is Stop during the games. After the games it is to play more.
    againLink.classList.toggle('primary', complete);
  }

  function renderNumbers() {
    if (counts.games === 0) {
      return;
    }
    setText('median-rounds', getRoundAt(0.5));
    [['longest', counts.longest], ['shortest', counts.shortest]].forEach(function (pair) {
      const game = pair[1];
      setText(pair[0] + '-rounds', game.rounds);
      setText(pair[0] + '-game', 'Game ' + number.format(game.seed) + '.');
      const link = document.getElementById(pair[0] + '-watch');
      link.href = run.game_url + '?game=' + game.seed;
      link.hidden = false;
    });
    if (time > 0) {
      setText('speed', number.format(Math.round(counts.games / (time / 1000))));
    }
  }

  function addCells(row, cells) {
    cells.forEach(function (cell, index) {
      const element = document.createElement(index === 0 ? 'th' : 'td');
      element.textContent = cell;
      if (index === 0) {
        element.scope = 'row';
      }
      row.appendChild(element);
    });
  }

  // Fill a table only while it is open.
  function renderTables() {
    if (seatTable.closest('details').open) {
      const body = seatTable.tBodies[0];
      body.textContent = '';
      run.players.forEach(function (name, seat) {
        addCells(body.insertRow(), [
          seat + 1, name, number.format(counts.wins[seat]), formatShare(getShare(counts.wins[seat]), 2),
        ]);
      });
    }
    if (roundsTable.closest('details').open) {
      const body = roundsTable.tBodies[0];
      body.textContent = '';
      counts.rounds.forEach(function (games, rounds) {
        // One game in a million is 0.0001%.
        addCells(body.insertRow(), [rounds, number.format(games), formatShare(getShare(games), 4)]);
      });
    }
  }

  const seatChart = makeChart('seat-chart');
  const roundsChart = makeChart('rounds-chart');

  function drawCharts() {
    drawSeats(seatChart);
    drawRounds(roundsChart);
    // A new drawing has new marks. Show the numbers of the same mark again.
    showMark(seatChart, seatChart.shown);
    showMark(roundsChart, roundsChart.shown);
  }

  function render() {
    renderStatus();
    renderNumbers();
    renderTables();
    drawCharts();
  }

  // Play the games. Ask the server for one batch after the other.
  async function play() {
    playing = true;
    failed = false;
    render();
    while (playing && counts.games < TOTAL) {
      const games = Math.min(batch, TOTAL - counts.games);
      const started = performance.now();
      let statistics;
      try {
        const response = await fetch(run.batch_url + '?players=' + SEATS +
          '&first=' + (run.first_seed + counts.games) + '&games=' + games);
        if (!response.ok) {
          throw new Error('batch answered ' + response.status);
        }
        statistics = await response.json();
      } catch (error) {
        failed = true;
        break;
      }
      const batchTime = performance.now() - started;
      time += batchTime;
      add(statistics);
      // Make the next batch bigger or smaller, so it takes about BATCH_TIME.
      batch = Math.round((batch * BATCH_TIME) / Math.max(batchTime, 10));
      batch = Math.max(MIN_BATCH, Math.min(run.max_batch, batch));
      render();
    }
    playing = false;
    render();
  }

  toggleButton.addEventListener('click', function () {
    if (playing) {
      // The batch in progress finishes. Then play stops.
      playing = false;
      renderStatus();
    } else {
      play();
    }
  });

  [seatTable, roundsTable].forEach(function (table) {
    table.closest('details').addEventListener('toggle', renderTables);
  });

  // Draw the charts again when the width changes.
  if (window.ResizeObserver) {
    const observer = new ResizeObserver(function () {
      requestAnimationFrame(function () {
        if (seatChart.holder.clientWidth !== seatChart.width || roundsChart.holder.clientWidth !== roundsChart.width) {
          drawCharts();
        }
      });
    });
    observer.observe(seatChart.holder);
    observer.observe(roundsChart.holder);
  } else {
    window.addEventListener('resize', drawCharts);
  }
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(drawCharts);
  }

  play();
})();
