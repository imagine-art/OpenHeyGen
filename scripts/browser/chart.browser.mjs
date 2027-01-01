import {button,createVideo,expect,test} from './fixtures.mjs';

// Counts the pixels of one color inside a canvas or a video frame.
const count=(page,selector,[r,g,b])=>page.locator(selector).evaluate((source,[r,g,b])=>{
  const canvas=document.createElement('canvas');
  canvas.width=source.videoWidth||source.width;canvas.height=source.videoHeight||source.height;
  const ctx=canvas.getContext('2d');ctx.drawImage(source,0,0);
  const {data}=ctx.getImageData(0,0,canvas.width,canvas.height);let n=0;
  for(let i=0;i<data.length;i+=4)if(Math.abs(data[i]-r)<40&&Math.abs(data[i+1]-g)<40&&Math.abs(data[i+2]-b)<40)n++;
  return n/(data.length/4);
},[r,g,b]);

for(const width of [1440,390])test('pasted numbers become a chart that is edited, kept and undone at '+width,async({page})=>{
  test.setTimeout(60000);
  await page.setViewportSize({width,height:860});
  await page.goto('./');
  await createVideo(page,'Our visitors doubled this spring, and the new opening hours helped.');
  const phone=width===390;
  const show=async()=>{if(phone)await button(page,'Tools').click();await button(page,'Elements').click();};
  await show();
  await button(page,'Columns').first().click();
  const box=page.locator('.ed-box[aria-label="Columns chart"]');
  await expect(box).toHaveCount(1);
  const numbers=page.getByRole('textbox',{name:'Names and numbers'});
  await expect(numbers).toHaveValue('January, 120\nFebruary, 180\nMarch, 260');
  await numbers.fill('Month\tVisitors\nMarch\t$1,200\nApril\t$2,400');
  await expect(page.locator('.ed-chart .notice')).toHaveCount(0);
  // A half-typed line is explained, and the chart keeps its last numbers.
  await numbers.fill('March, 1200\nApril');
  await expect(page.getByText(/Line 2/)).toBeVisible();
  await expect(numbers).toHaveAttribute('aria-invalid','true');
  await numbers.fill('March, $1,200\nApril, $2,400\nMay, $600');
  await expect(numbers).not.toHaveAttribute('aria-invalid','true');
  await page.getByRole('textbox',{name:'Title',exact:true}).fill('Ticket sales');
  const kinds=page.getByRole('group',{name:'Kind of chart'});
  for(const kind of ['Bars','Line','Donut']){
    await button(kinds,kind).click();
    await expect(button(kinds,kind)).toHaveAttribute('aria-pressed','true');
  }
  await expect(page.getByText('Chart color')).toHaveCount(0);
  await numbers.fill('March, 5\nApril, -2');
  await expect(page.getByText(/below zero/)).toBeVisible();
  await numbers.fill('March, $1,200\nApril, $2,400\nMay, $600');
  await button(kinds,'Columns').click();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await button(page,/Save now/).click();
  await expect(button(page,'Saved in this browser. Save now')).toBeVisible();
  await page.reload();
  await expect(numbers).toHaveValue('March, $1200\nApril, $2400\nMay, $600');
  const title=page.getByRole('textbox',{name:'Title',exact:true});
  await expect(title).toHaveValue('Ticket sales');
  await title.fill('Changed');
  await title.blur();
  await button(page,/^Undo/).first().click();
  await expect(title).toHaveValue('Ticket sales');
  // From the canvas, Enter opens the numbers again.
  await button(page,'Close Elements').click();
  if(phone)await button(page,'Canvas').click();
  await expect(numbers).toBeHidden();
  await box.press('Enter');
  await expect(numbers).toBeVisible();
});

test('the exported video shows the columns growing',async({page})=>{
  test.setTimeout(60000);
  await page.goto('./');
  await createVideo(page,'Our visitors doubled this spring, and the new opening hours helped.');
  await button(page,'Elements').click();
  await button(page,'Columns').first().click();
  await expect(page.locator('.ed-box[aria-label="Columns chart"]')).toHaveCount(1);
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
  const blue=async time=>{
    await player.evaluate((v,time)=>new Promise(done=>{v.onseeked=done;v.currentTime=time;}),time);
    return count(page,'.wa-player video',[37,125,224]);
  };
  const [early,late,later]=[await blue(.25),await blue(1.8),await blue(2.6)];
  expect(late).toBeGreaterThan(.02);
  expect(early).toBeLessThan(late*.8);
  expect(Math.abs(later-late)).toBeLessThan(late*.05);
});
