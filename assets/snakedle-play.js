'use strict';

const SnakedlePlay = (() => {
    function createSimulator(advanceState, cellKey, countBits) {
        let map = null, fruitIndex, targetMask, prefix = [], frames = [], resultKey, resultLimit, result;
        return (puzzle, moves, moveLimit = null) => {
            if (!puzzle) return { frames: [], state: 'running', movesUsed: 0, fruitsEaten: 0 };
            if (map !== puzzle) {
                map = puzzle;
                fruitIndex = new Map(puzzle.fruits.map((fruit, i) => [cellKey(fruit.x, fruit.y), i]));
                targetMask = (1 << puzzle.fruits.length) - 1;
                prefix = [];
                frames = [{ body: puzzle.snakeStart, mask: 0, state: 'running' }];
                result = null;
            }
            const key = moves.join('');
            if (result && resultKey === key && resultLimit === moveLimit) return result;
            let common = 0;
            while (common < prefix.length && common < moves.length && prefix[common] === moves[common]) common++;
            prefix.length = common;
            frames.length = common + 1;
            let frame = frames[common];
            for (let i = common; i < moves.length && frame.state === 'running'; i++) {
                const step = advanceState(frame.body, frame.mask, moves[i], puzzle.walls, fruitIndex);
                frame = step.valid
                    ? { body: step.body, mask: step.mask, state: step.mask === targetMask ? 'win' : 'running' }
                    : { body: frame.body, mask: frame.mask, state: 'dead' };
                prefix.push(moves[i]);
                frames.push(frame);
            }
            const output = frames.slice();
            result = { frames: output, state: frame.state, movesUsed: prefix.length, fruitsEaten: countBits(frame.mask) };
            if (moveLimit !== null && frame.state === 'running') {
                result.outOfMoves = moves.length >= moveLimit;
                if (result.outOfMoves) output[output.length - 1] = { ...frame, state: 'out_of_moves' };
            }
            resultKey = key;
            resultLimit = moveLimit;
            return result;
        };
    }

    function createMoveGridRenderer() {
        let previousCells = [], previous = [];
        return (cells, moves, arrows, crashIndex = -1) => {
            if (cells.length !== previousCells.length || cells[0] !== previousCells[0]) {
                previousCells = cells.slice();
                previous = [];
            }
            const length = Math.min(cells.length, Math.max(previous.length, moves.length));
            for (let i = 0; i < length; i++) {
                const move = moves[i];
                const state = move ? move + (i === crashIndex ? '!' : '') : '';
                if (state === (previous[i] || '')) continue;
                const cell = cells[i];
                cell.textContent = move ? arrows[move] : '';
                cell.classList.toggle('filled', Boolean(move));
                cell.classList.toggle('crash', Boolean(move) && i === crashIndex);
                previous[i] = state;
            }
            previous.length = Math.min(cells.length, moves.length);
        };
    }

    function createBoardRenderer(canvas, ctx, drawStatic, drawFruits, drawSnake) {
        const background = document.createElement('canvas');
        const fruitLayer = document.createElement('canvas');
        const bg = background.getContext('2d');
        const fruits = fruitLayer.getContext('2d');
        let map = null, size = 0, lastMask = -1, lastFrame = null;
        return (puzzle, gridSize, cellSize, frame) => {
            if (map !== puzzle || size !== gridSize || background.width !== canvas.width || background.height !== canvas.height) {
                map = puzzle;
                size = gridSize;
                background.width = fruitLayer.width = canvas.width;
                background.height = fruitLayer.height = canvas.height;
                drawStatic(bg, puzzle, gridSize, cellSize);
                lastMask = -1;
                lastFrame = null;
            }
            if (lastFrame && lastFrame.mask === frame.mask && lastFrame.state === frame.state &&
                lastFrame.body.length === frame.body.length &&
                lastFrame.body.every((p, i) => p.x === frame.body[i].x && p.y === frame.body[i].y)) return;
            if (lastMask !== frame.mask) {
                fruits.drawImage(background, 0, 0);
                drawFruits(fruits, puzzle, cellSize, frame.mask);
                lastMask = frame.mask;
            }
            ctx.drawImage(fruitLayer, 0, 0);
            drawSnake(ctx, cellSize, frame);
            lastFrame = frame;
        };
    }

    function bindSwipe(canvas, move, canMove) {
        let gesture = null;
        const threshold = 18;
        canvas.addEventListener('pointerdown', event => {
            if (event.pointerType === 'mouse' || !event.isPrimary || gesture || !canMove()) return;
            gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, used: false };
            canvas.setPointerCapture(event.pointerId);
        });
        function advance(event) {
            if (!gesture || gesture.id !== event.pointerId || gesture.used) return;
            const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
            if (Math.max(Math.abs(dx), Math.abs(dy)) < threshold) return;
            gesture.used = true;
            if (canMove()) move(Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'R' : 'L') : (dy > 0 ? 'D' : 'U'));
        }
        canvas.addEventListener('pointermove', advance);
        canvas.addEventListener('pointerup', event => {
            advance(event);
            if (gesture && gesture.id === event.pointerId) gesture = null;
        });
        function cancel(event) {
            if (gesture && gesture.id === event.pointerId) gesture = null;
        }
        canvas.addEventListener('pointercancel', cancel);
        canvas.addEventListener('lostpointercapture', cancel);
    }

    function setText(element, value) {
        if (element.textContent !== value) element.textContent = value;
    }

    return { createSimulator, createMoveGridRenderer, createBoardRenderer, bindSwipe, setText };
})();
