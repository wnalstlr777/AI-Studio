import {test,expect} from '@playwright/test';

async function openSea(page,project){
 if(project==='desktop')await page.setViewportSize({width:640,height:480});
 const response=await page.goto('./',{waitUntil:'domcontentloaded'});
 expect(response?.ok(),`Sea must respond successfully (URL: ${page.url()}, HTTP: ${response?.status()??'no response'})`).toBeTruthy();
 const canvas=page.locator('canvas').first();
 await expect(canvas).toBeVisible({timeout:30000});
 await page.waitForFunction(()=>Boolean(window.oceanCruise?.renderer));
 // Match Sea's browser smoke runner so software WebGL can keep rendering in CI.
 // The separate performance tests observe the real defaults before any override.
 await page.evaluate(()=>window.oceanCruise.renderer.setPixelRatio(.25));
 await expect(page.locator('#sea-loading')).toBeHidden({timeout:30000});
}

test('Sea loads without fatal page errors and exposes the aquaculture UI',async({page},testInfo)=>{
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await openSea(page,testInfo.project.name);
 await expect(page.locator('#whale-summon')).toHaveCount(1);
 await page.keyboard.press('Space');
 const book=page.locator('#aquaculture-toggle');
 await expect(book).toBeVisible();
 await book.click();
 const panel=page.getByRole('region',{name:'공동 양식과 물고기 도감'});
 await expect(panel).toBeVisible();
 await expect(panel.locator('.aqua-fish')).toHaveCount(10);
 expect(errors,'Uncaught JavaScript exceptions').toEqual([]);
});

async function setOverview(page,overview){
 const toggle=page.locator('#camera-toggle');
 await expect(toggle).toHaveAttribute('aria-pressed',String(!overview));
 await toggle.click();
 await expect(toggle).toHaveAttribute('aria-pressed',String(overview));
}

async function aquacultureWorld(page){
 return page.evaluate(()=>{
  const root=window.oceanCruise?.scene.getObjectByName('shared-aquaculture');
  if(!root)return null;
  const pens=[];
  root.traverse(object=>{if(object.name.startsWith('fish-pen-'))pens.push(object.name);});
  const fry=root.getObjectByName('fry-schools-instanced');
  return {
   pens:pens.sort(),
   pensVisible:pens.map(name=>root.visible&&root.getObjectByName(name).visible),
   fryVisible:fry?root.visible&&fry.visible:null,
  };
 });
}

test('overview hides aquaculture and character view restores both pens and fry',async({page},testInfo)=>{
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await openSea(page,testInfo.project.name);
 const worldLabels=page.locator('.aqua-world-label:visible,.aqua-school-label:visible,.aqua-interact:visible,.aqua-showcase:visible');
 const pens=['fish-pen-A','fish-pen-B'];

 await setOverview(page,true);
 await expect.poll(()=>aquacultureWorld(page)).toEqual({pens,pensVisible:[false,false],fryVisible:false});
 await expect(worldLabels).toHaveCount(0);
 await expect(page.locator('#aquaculture-toggle')).toBeHidden();

 await setOverview(page,false);
 await expect.poll(()=>aquacultureWorld(page)).toEqual({pens,pensVisible:[true,true],fryVisible:true});
 await expect(page.locator('#aquaculture-toggle')).toBeVisible();
 await expect(page.locator('.aqua-school-label')).toHaveCount(0);

 await setOverview(page,true);
 await expect.poll(()=>aquacultureWorld(page)).toEqual({pens,pensVisible:[false,false],fryVisible:false});
 await expect(worldLabels).toHaveCount(0);
 expect(errors,'Uncaught JavaScript exceptions').toEqual([]);
});
