const { test, expect } = require('@playwright/test');

const KEY = 'click10k-v1';
const FACES = ['something', 'impressed', 'ghost', 'joker'];

/** Seed saved progress before the page script runs. */
async function seed(page, value) {
  await page.addInitScript(([k, v]) => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
      sessionStorage.setItem('seeded', '1');
    }
  }, [KEY, value]);
}

async function open(page) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('./');
  await expect(page.locator('#face')).toBeVisible();
  return errors;
}

const count = page => page.locator('#digits').textContent();
const box = page => page.locator('#face').boundingBox();
const center = b => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
const inside = (p, b) => p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;
const faceSrc = page => page.locator('#faceImg').getAttribute('src');

/** Click the face wherever it is, spaced out past the 40ms rate cap. */
async function hit(page, times = 1) {
  for (let i = 0; i < times; i++) {
    const c = center(await box(page));
    await page.mouse.click(c.x, c.y);
    await page.waitForTimeout(50);
  }
}

test.describe('첫 화면', () => {
  test('게임 화면이 뜨고 클리어 창은 숨겨져 있다', async ({ page }) => {
    const errors = await open(page);
    await expect(page.locator('#clear')).toBeHidden();
    await expect(page.locator('#hint')).toBeVisible();
    expect(await count(page)).toBe('00000');
    await expect(page.locator('#pct')).toHaveText('0.00%');
    expect(errors).toEqual([]);
  });

  test('얼굴이 아레나 안에 있고 가로 스크롤이 없다', async ({ page }) => {
    await open(page);
    const a = await page.locator('#arena').boundingBox();
    const f = await box(page);
    expect(f.x).toBeGreaterThanOrEqual(a.x);
    expect(f.y).toBeGreaterThanOrEqual(a.y);
    expect(f.x + f.width).toBeLessThanOrEqual(a.x + a.width);
    expect(f.y + f.height).toBeLessThanOrEqual(a.y + a.height);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('창 크기를 줄여도 얼굴이 아레나 밖으로 나가지 않는다', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await open(page);
    await hit(page, 3);
    await page.setViewportSize({ width: 360, height: 600 });
    await page.waitForTimeout(100);
    const a = await page.locator('#arena').boundingBox();
    const f = await box(page);
    expect(f.x + f.width).toBeLessThanOrEqual(a.x + a.width + 1);
    expect(f.y + f.height).toBeLessThanOrEqual(a.y + a.height + 1);
  });
});

test.describe('클릭', () => {
  test('얼굴을 클릭하면 카운트가 오르고 얼굴이 다른 곳으로 옮겨간다', async ({ page }) => {
    await open(page);
    const before = await box(page);
    await hit(page);
    expect(await count(page)).toBe('00001');
    await expect(page.locator('#combo')).toHaveText('1');
    await expect(page.locator('#hint')).toBeHidden();
    const after = await box(page);
    expect(inside(center(before), after)).toBe(false);
  });

  test('빈 곳을 클릭하면 빗나감이 오르고 콤보가 끊긴다', async ({ page }) => {
    await open(page);
    await hit(page, 3);
    await expect(page.locator('#combo')).toHaveText('3');
    const a = await page.locator('#arena').boundingBox();
    const f = await box(page);
    // pick an arena corner away from the face
    const p = f.x - a.x > a.width / 2 ? { x: a.x + 8, y: a.y + 8 } : { x: a.x + a.width - 8, y: a.y + 8 };
    await page.mouse.click(p.x, p.y);
    await expect(page.locator('#miss')).toHaveText('1');
    await expect(page.locator('#combo')).toHaveText('0');
    expect(await count(page)).toBe('00003');
  });

  test('클릭할 때마다 얼굴 4장이 순서대로 바뀐다', async ({ page }) => {
    await open(page);
    const seen = [await faceSrc(page)];
    for (let i = 0; i < 4; i++) { await hit(page); seen.push(await faceSrc(page)); }
    expect(seen).toEqual([...FACES, FACES[0]].map(f => `img/${f}.png`));
  });

  test('모든 얼굴 이미지가 실제로 로드된다', async ({ page }) => {
    await open(page);
    for (const f of FACES) {
      const res = await page.request.get(`img/${f}.png`);
      expect(res.status(), f).toBe(200);
    }
  });
});

test.describe('매크로 방지', () => {
  test('같은 자리를 반복 클릭하면 첫 번째만 인정된다', async ({ page }) => {
    await open(page);
    const c = center(await box(page));
    for (let i = 0; i < 20; i++) { await page.mouse.click(c.x, c.y); await page.waitForTimeout(50); }
    expect(await count(page)).toBe('00001');
    await expect(page.locator('#miss')).toHaveText('19');
  });

  test('스크립트로 만든 클릭은 세지 않는다', async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      const f = document.getElementById('face');
      const a = document.getElementById('arena');
      for (let i = 0; i < 50; i++) {
        f.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        a.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        f.click();
      }
    });
    expect(await count(page)).toBe('00000');
    await expect(page.locator('#miss')).toHaveText('0');
  });

  test('키보드로는 클릭할 수 없다', async ({ page }) => {
    await open(page);
    await page.locator('#face').focus();
    for (const k of ['Enter', 'Space', 'Enter', 'Space']) await page.keyboard.press(k);
    expect(await count(page)).toBe('00000');
  });

  test('40ms 안에 들어온 클릭은 무시된다', async ({ page }) => {
    await page.clock.install();
    await open(page);
    await page.clock.pauseAt(Date.now() + 1000);
    await hit(page);
    const c = center(await box(page));
    await page.mouse.click(c.x, c.y);          // same frozen instant: ignored
    expect(await count(page)).toBe('00001');
    await page.clock.runFor(50);
    await page.mouse.click(c.x, c.y);          // face did not move, so this one counts
    expect(await count(page)).toBe('00002');
  });
});

test.describe('소리', () => {
  test('클릭하는 순간 앞쪽 무음을 건너뛰고 바로 재생한다', async ({ page }) => {
    await page.addInitScript(() => {
      window.__starts = [];
      const orig = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (when, offset) {
        window.__starts.push({ when: when || 0, offset: offset || 0, at: performance.now() });
        return orig.apply(this, arguments);
      };
    });
    await open(page);
    await hit(page);                                   // unlocks audio; buffers may still be decoding
    // decoding happens at page load, so playback must be ready well before a player could click twice
    await expect.poll(async () => {
      await hit(page);
      return page.evaluate(() => window.__starts.length);
    }, { timeout: 5000 }).toBeGreaterThan(0);
    const s = await page.evaluate(() => window.__starts.at(-1));
    expect(s.when).toBe(0);
    // tick.mp3 is near-silent until ~0.34s; playback must jump to just before that
    expect(s.offset).toBeGreaterThan(0.28);
    expect(s.offset).toBeLessThan(0.37);
  });

  test('소리 끄기를 누르면 재생하지 않는다', async ({ page }) => {
    await page.addInitScript(() => {
      window.__starts = 0;
      const orig = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function () { window.__starts++; return orig.apply(this, arguments); };
    });
    await open(page);
    await page.locator('#mute').click();
    await expect(page.locator('#mute')).toHaveText('♪ 소리 꺼짐');
    await page.waitForTimeout(500);
    await hit(page, 5);
    expect(await page.evaluate(() => window.__starts)).toBe(0);
  });
});

test.describe('저장', () => {
  test('새로고침해도 진행 상황이 유지된다', async ({ page }) => {
    await open(page);
    await hit(page, 3);
    await page.reload();
    expect(await count(page)).toBe('00003');
    await expect(page.locator('#clear')).toBeHidden();
  });

  for (const [name, value, expected] of [
    ['깨진 JSON', '{not json', '00000'],
    ['문자열 숫자', { n: 'abc', miss: null }, '00000'],
    ['음수', { n: -50, miss: -1, active: -9 }, '00000'],
    ['소수', { n: 12.7 }, '00012'],
    ['배열', [1, 2, 3], '00000']
  ]) {
    test(`저장값이 이상해도 안전하게 시작한다: ${name}`, async ({ page }) => {
      await seed(page, value);
      const errors = await open(page);
      expect(await count(page)).toBe(expected);
      await expect(page.locator('#clear')).toBeHidden();
      await expect(page.locator('#miss')).toHaveText('0');
      expect(errors).toEqual([]);
    });
  }

  test('목표보다 큰 저장값은 목표로 잘리고 클리어로 처리된다', async ({ page }) => {
    await seed(page, { n: 1e9, best: 1e9 });
    await open(page).catch(() => {});
    await expect(page.locator('#clear')).toBeVisible();
    await expect(page.locator('#rCombo')).toHaveText('10,000');
  });
});

test.describe('진행과 클리어', () => {
  test('1,000번째 클릭에서 대사가 바뀐다', async ({ page }) => {
    await seed(page, { n: 999 });
    await open(page);
    await hit(page);
    await expect(page.locator('#line')).toHaveText('1,000번! 아직 몸풀기');
    await expect(page.locator('.banner')).toHaveText('1,000번! 아직 몸풀기');
  });

  test('10,000번째 클릭에서 클리어 창이 뜨고 더 이상 세지 않는다', async ({ page }) => {
    await seed(page, { n: 9999, miss: 7, active: 3600000, best: 120 });
    await open(page);
    await expect(page.locator('#clear')).toBeHidden();
    await hit(page);
    await expect(page.locator('#clear')).toBeVisible();
    await expect(page.locator('#rTime')).toHaveText('1:00:00');
    await expect(page.locator('#rMiss')).toHaveText('7');
    await expect(page.locator('#pct')).toHaveText('100.00%');
    await page.reload();
    await expect(page.locator('#clear')).toBeVisible();
  });

  test('다시 하기를 누르면 처음부터 시작한다', async ({ page }) => {
    await seed(page, { n: 10000 });
    await page.goto('./');
    await expect(page.locator('#clear')).toBeVisible();
    await page.locator('#again').click();
    await expect(page.locator('#clear')).toBeHidden();
    expect(await count(page)).toBe('00000');
    await page.reload();
    expect(await count(page)).toBe('00000');
  });

  test('처음부터 버튼은 두 번 눌러야 초기화된다', async ({ page }) => {
    await open(page);
    await hit(page, 2);
    const reset = page.locator('#reset');
    await reset.click();
    await expect(reset).toHaveText('정말 초기화?');
    expect(await count(page)).toBe('00002');
    await reset.click();
    expect(await count(page)).toBe('00000');
    await expect(reset).toHaveText('처음부터');
  });

  test('처음부터 확인은 3초 뒤 원래대로 돌아간다', async ({ page }) => {
    await open(page);
    const reset = page.locator('#reset');
    await reset.click();
    await expect(reset).toHaveText('정말 초기화?');
    await expect(reset).toHaveText('처음부터', { timeout: 4500 });
  });
});
