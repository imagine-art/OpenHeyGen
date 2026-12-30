import { test, expect } from '@playwright/test';
import { button } from './fixtures.mjs';

test.skip(process.env.REAL_TRANSLATE !== '1','Opt in to downloading free model files.');
async function source(page) {
  test.setTimeout(300000);
  page.on('console',m=>{if(m.type()==='error')console.error(m.text());});
  page.on('requestfailed',r=>console.error(r.url().split('?')[0],r.failure()?.errorText));
  await page.goto('./#/translate');
  const chooser = page.waitForEvent('filechooser');
  await button(page,'Browse local files').click();
  await (await chooser).setFiles('docs/local-runs/postcard.mp4');
  await expect(button(page,'Automatic transcription')).toBeVisible();
}

const speaks = async (page, language) => {
  await button(page,'Source video language: Auto-detect').click();
  await page.getByRole('radio',{name:language,exact:true}).check();
  await page.keyboard.press('Escape');
};

test('Whisper Tiny detects English, shows word offsets, cancels and runs again offline',async({page})=>{
  await source(page);
  page.on('dialog',d=>d.accept());
  await button(page,'Automatic transcription').click();
  await button(page,'Cancel transcription').click();
  await expect(page.locator('.tr-words')).toHaveCount(0);
  await button(page,'Automatic transcription').click();
  const words = page.locator('.tr-words');
  const finish = () => expect(button(page,'Automatic transcription')).toBeVisible({timeout:150000});
  await finish();
  await expect(words,await page.locator('.tr-card').innerText()).toContainText('English');
  await words.locator('summary').click();
  await expect(words).toContainText(/quiet|moment|waves|listen/i);
  const times = await words.locator('button').allTextContents();
  expect(times.length).toBeGreaterThan(5);
  const at = times.findIndex(s=>Number(s.match(/([\d.]+)–/)?.[1])>.2);
  expect(at).toBeGreaterThan(0);
  await words.locator('button').nth(at).click();
  const seconds=Number(times[at].match(/([\d.]+)–/)?.[1]);
  await expect.poll(()=>page.locator('.tr-card video').evaluate(v=>v.currentTime)).toBeCloseTo(seconds,2);
  const sizes=await page.evaluate(async()=>{
    const cache=await caches.open('openheygen-models-v1');
    const urls=(await cache.keys()).filter(k=>k.url.includes('whisper-tiny/'));
    return Promise.all(urls.map(async k=>Number((await (await cache.match(k)).blob()).size)));
  });
  expect(sizes.reduce((n,v)=>n+v,0)).toBe(43613734);
  await page.route('https://**',r=>r.abort());
  await speaks(page,'English');
  await page.getByLabel('Cue 1 text').fill('Checking the offline pass');
  await button(page,'Automatic transcription').click();
  await finish();
  await expect(page.getByLabel('Cue 1 text')).not.toHaveValue('Checking the offline pass');
  await expect(words.locator('button')).toHaveText(times);
  await expect(page.getByText(/could not get this tool/i)).toHaveCount(0);
  await page.getByText('Language downloads and licenses').click();
  await expect(page.getByText(/7 of 7 files saved/)).toBeVisible();
  await button(page,'Remove Whisper Tiny').click();
  await expect(page.getByText(/0 of 7 files saved/)).toBeVisible();
});

test('OPUS translates unlocked English lines locally, keeps glossary terms and reopens edited language drafts',async({page})=>{
  await source(page);
  await speaks(page,'English');
  await button(page,'Translate to: Choose languages').click();
  await page.getByRole('checkbox',{name:'Spanish',exact:true}).check();
  await page.keyboard.press('Escape');
  await page.evaluate(()=>localStorage.setItem('ov.glossary',JSON.stringify([
    {id:'site',text:'North Bay',createdAt:1,keep:true,say:[],translate:[]}
  ])));
  await page.getByLabel('Import subtitles or script').setInputFiles({
    name:'example.srt',mimeType:'text/plain',
    buffer:Buffer.from('1\n00:00:00,125 --> 00:00:01,500\nHello.\n\n2\n00:00:01,625 --> 00:00:04,000\nThe house is blue. North Bay\n')
  });
  const one = page.getByLabel('Cue 1 text');
  const two = page.getByLabel('Cue 2 text');
  await page.getByLabel('Create a manual translation').selectOption('Spanish');
  await one.fill('Texto aprobado.');
  await button(page,'Lock cue 1').click();
  await two.fill('Revisar');
  await button(page,'Undo').click();
  await expect(two).toHaveValue('The house is blue. North Bay');
  await button(page,'Redo').click();
  await expect(two).toHaveValue('Revisar');
  page.on('dialog',dialog=>dialog.accept());
  await button(page,'Translate').click();
  await expect(two).toHaveValue(/casa.*azul.*North Bay/i,{timeout:180000});
  await expect(one).toBeDisabled();
  await expect(one).toHaveValue('Texto aprobado.');
  const spanish=await two.inputValue();
  await page.getByLabel('Create a manual translation').selectOption('French');
  await one.fill('Bonjour.');
  await button(page,'Save draft').click();
  await expect(page.getByText('Draft saved in this browser.')).toBeVisible();
  await page.reload();
  await button(page,'Open saved draft').click();
  await expect(one).toHaveValue('Bonjour.');
  await button(page,'Spanish').click();
  await expect(two).toHaveValue(spanish);
  await expect(one).toBeDisabled();
  await button(page,'Original').click();
  await expect(one).toHaveValue('Hello.');
  await expect(two).toHaveValue('The house is blue. North Bay');
});
