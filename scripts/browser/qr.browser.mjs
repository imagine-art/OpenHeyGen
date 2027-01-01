import jsQR from 'jsqr';
import {button,createVideo,expect,test} from './fixtures.mjs';

// Reads the code from a canvas or a video frame, like a phone does.
async function scan(page,selector){
  const {raw,width,height}=await page.locator(selector).evaluate(source=>{
    const canvas=document.createElement('canvas');
    canvas.width=source.videoWidth||source.width;canvas.height=source.videoHeight||source.height;
    const ctx=canvas.getContext('2d');ctx.drawImage(source,0,0);
    const {data}=ctx.getImageData(0,0,canvas.width,canvas.height);let raw='';
    for(let i=0;i<data.length;i+=32768)raw+=String.fromCharCode(...data.subarray(i,i+32768));
    return {raw:btoa(raw),width:canvas.width,height:canvas.height};
  });
  return jsQR(new Uint8ClampedArray(Buffer.from(raw,'base64')),width,height)?.data;
}
const words='Our new menu is ready. Point your phone at the code to see every dish, book a table and tell us what you think.';
const canvas='canvas[aria-label="Scene 1"]';

for(const width of [1440,390])test('a link becomes a code that is checked, edited, kept and undone at '+width,async({page})=>{
  test.setTimeout(60000);
  await page.setViewportSize({width,height:860});
  await page.goto('./');
  await createVideo(page,words);
  const phone=width===390;
  if(phone)await button(page,'Tools').click();
  await button(page,'Elements').click();
  const field=page.getByRole('textbox',{name:'Link for viewers'});
  await field.fill('javascript:alert(1)');
  await field.press('Enter');
  await expect(page.getByText(/Use a web link/)).toBeVisible();
  const box=page.locator('.ed-box[aria-label="QR code"]');
  await expect(box).toHaveCount(0);
  await field.fill('example.com/menu');
  await field.press('Enter');
  await expect(box).toHaveCount(1);
  const link=page.getByRole('textbox',{name:'Link',exact:true});
  await expect(link).toHaveValue('https://example.com/menu');
  await expect(page.locator('.ed-qr .notice-warn')).toHaveCount(0);
  await expect.poll(()=>scan(page,canvas)).toBe('https://example.com/menu');
  await link.fill('example.com/new menu');
  await expect(link).toHaveAttribute('aria-invalid','true');
  await link.fill('example.com/drinks');
  await link.blur();
  await expect(link).toHaveValue('https://example.com/drinks');
  await expect.poll(()=>scan(page,canvas)).toBe('https://example.com/drinks');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await button(page,'Write the link next to the code').click();
  await expect(page.locator('.ed-box[aria-label="Text: example.com/drinks"]')).toHaveCount(1);
  await button(page,/^Undo/).first().click();
  await expect(page.locator('.ed-box[aria-label="Text: example.com/drinks"]')).toHaveCount(0);
  await button(page,/Save now/).click();
  await expect(button(page,'Saved in this browser. Save now')).toBeVisible();
  await page.reload();
  await expect(box).toHaveCount(1);
  await expect.poll(()=>scan(page,canvas)).toBe('https://example.com/drinks');
});

test('the code can be scanned from the exported video',async({page})=>{
  test.setTimeout(60000);
  await page.goto('./');
  await createVideo(page,'Point your phone at the code to see every dish and book a table.');
  await button(page,'Elements').click();
  await page.getByRole('textbox',{name:'Link for viewers'}).fill('example.com/summer/menu?table=12');
  await button(page,'Add QR code').click();
  await button(page,'Use without narration').click();
  await button(page,'Generate').click();
  const dialog=page.getByRole('dialog');
  await button(dialog,'Export video').click();
  await expect(button(dialog,'Download')).toBeVisible({timeout:30000});
  await button(dialog,'Close').click();
  await page.goto('./#/videos');
  await page.locator('a[href^="#/watch/"]').first().click();
  const player=page.locator('.wa-player video');
  await expect.poll(()=>player.evaluate(v=>v.readyState)).toBeGreaterThanOrEqual(2);
  await player.evaluate(v=>new Promise(done=>{v.onseeked=done;v.currentTime=1.5;}));
  expect(await scan(page,'.wa-player video')).toBe('https://example.com/summer/menu?table=12');
});
