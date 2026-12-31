/* Actual-browser checks. Run against a freshly built output:
 * STORE_PREVIEW_DIR=/tmp/57store-new-preview node --test tests/test_store.mjs
 * Requires Playwright and its Chromium browser; no network service is used.
 */
import assert from 'node:assert/strict';
import {readFile, stat} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import path from 'node:path';
import test from 'node:test';

const preview=process.env.STORE_PREVIEW_DIR;

test('Store browser QA',{skip:!preview,timeout:120000},async t=>{
  const {chromium}=createRequire(import.meta.url)('playwright');
  const root=path.resolve(preview);
  const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json','.woff2':'font/woff2','.svg':'image/svg+xml','.gif':'image/gif','.png':'image/png','.webp':'image/webp'};
  const server=createServer(async(request,response)=>{
    try {
      const pathname=decodeURIComponent(new URL(request.url,'http://localhost').pathname);
      let file=path.resolve(root,'.'+pathname);
      if(file!==root&&!file.startsWith(root+path.sep))throw Error('Path leaves output');
      if((await stat(file)).isDirectory())file=path.join(file,'index.html');
      response.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});
      response.end(await readFile(file));
    } catch {response.writeHead(404);response.end('Not found');}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true});
  t.after(()=>browser.close());
  const assertEntrance=async(page,js=true)=>{
    assert.equal(await page.locator('body.store-home').count(),1);
    assert.deepEqual(await page.evaluate(()=>[...document.styleSheets].filter(s=>s.href).map(s=>new URL(s.href).pathname)),['/store/style.css']);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(!js){
      const links=page.getByRole('link');
      assert.deepEqual(await links.evaluateAll(nodes=>nodes.map(a=>new URL(a.href).pathname).sort()),['/cctv/','/receipt/','/sys/']);
      for(const link of await links.all())assert.ok(await link.isVisible());
      return;
    }
    await page.getByRole('button',{name:'Use FS-57 terminal'}).waitFor({timeout:5000});
    const display=page.locator('canvas#display');
    const box=await display.boundingBox();
    assert.ok(box && box.width<box.height && Math.abs(box.x+box.width/2-page.viewportSize().width/2)<2,'Portrait display stays centered');
    assert.ok(await display.evaluate(c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===1 && v>130)),'The display has lit pixels');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollHeight<=innerHeight+1));
  };

  await t.test('FS-57 flicker is subtle and stops with reduced motion',async t=>{
    const context=await browser.newContext({viewport:{width:375,height:667},reducedMotion:'no-preference'});
    t.after(()=>context.close());
    const page=await context.newPage();
    await page.goto(origin+'/');
    const screen=page.locator('#display');
    const levels=await screen.evaluate(c=>c.getAnimations().flatMap(a=>
      a.effect.getKeyframes().map(frame=>Number(frame.opacity))));
    assert.equal(Math.max(...levels),1);
    assert.ok(Math.min(...levels)>=.97 && Math.min(...levels)<1);
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.equal(await screen.evaluate(c=>getComputedStyle(c).animationName),'none');
    assert.equal(await screen.evaluate(c=>getComputedStyle(c).opacity),'1');
  });

  for(const [width,height] of [[320,568],[375,667],[768,1024],[1440,900]]){
    await t.test(`Street and its return link at ${width}px`,async t=>{
      const context=await browser.newContext({viewport:{width,height},javaScriptEnabled:width!==320});
      t.after(()=>context.close());
      const page=await context.newPage();
      await page.goto(origin+'/street/');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'No horizontal overflow on the street');
      assert.equal(await page.locator('image#store-threshold').getAttribute('href'),'/store/assets/room-5a2f0073c51e.png','The street retains its own threshold image');
      const door=page.locator('svg.bookshop');
      assert.ok(await door.locator('.shop-sign[aria-label="book"]').isVisible(),'The lowercase book sign is visible');
      assert.equal(await page.locator('.road').count(),0,'No roadway separates the two buildings');
      const block=await page.locator('.block').boundingBox();
      const facade=await door.boundingBox();
      const entrance=await page.locator('a.return-store').boundingBox();
      assert.ok(facade.x>=0 && facade.y>=0 && facade.height>facade.width,'The bookshop door stays in frame');
      assert.ok(facade.x+facade.width<entrance.x+entrance.width/2,'The bookshop door sits left of the store entrance');
      const doorWidth=facade.width/block.width;
      const doorHeight=facade.height/block.width;
      const gap=(entrance.y-facade.y-facade.height)/block.width;
      assert.ok(doorWidth>=.08 && doorWidth<=.11,'The single door is about half as wide as the double doors');
      assert.ok(doorHeight>=.12 && doorHeight<=.17,'The single door height is 12–17% of the scene width');
      assert.ok(gap>=.30 && gap<=.40,'The gap between doors spans 30–40% of the scene width');
      await Promise.all([page.waitForURL(origin+'/'),page.locator('a.return-store').click()]);
      await assertEntrance(page,width!==320);
    });

    await t.test(`FS-57 navigation at ${width}px`,async t=>{
      const touch=width<768;
      const context=await browser.newContext({viewport:{width,height},hasTouch:touch,reducedMotion:'reduce'});
      t.after(()=>context.close());
      const page=await context.newPage(),errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      page.setDefaultTimeout(5000);
      await page.goto(origin+'/');
      await assertEntrance(page);
      const button=name=>page.getByRole('button',{name});
      const press=name=>touch?button(name).tap():button(name).click();
      const link=page.getByRole('link');
      const destination=async()=>new URL(await link.getAttribute('href'),origin);
      for(const [label,route] of [['CCTV','/cctv/'],['Receipt','/receipt/'],['System','/sys/']]){
        await press(new RegExp('^'+label+', X'));
        assert.equal((await destination()).pathname,route);
      }
      await press('Use FS-57 terminal');
      assert.equal(await button(/^L1 virtual, Blog/).getAttribute('aria-pressed'),'true');
      await press('Open Blog');
      assert.equal(await button('Persistence').getAttribute('aria-pressed'),'true');
      assert.equal(await button('Last three months').getAttribute('aria-pressed'),'true');
      const total=Number((await button(/^All, \d+ records/).getAttribute('aria-label')).split(' ')[1]);
      assert.ok(Number.isInteger(total) && total>=0);
      assert.equal(await link.count(),total?1:0);
      if(total){
        assert.match((await destination()).hostname,/^(flux|savour|devlog|roll)\.fivsevn\.com$/);
        if(total>1)await press('Previous record');
      }
      await press('Return to FS-57');
      if(total)assert.match(await page.locator('#status').textContent(),/Retained/);
      for(const [key,name,bearing] of [['4','mi',330],['5','SbS0021',210],['3','Y.29',90]]){
        const slot=button('L2 virtual, '+name+',');
        assert.equal(await slot.getAttribute('aria-keyshortcuts'),key);
        if(touch)await slot.tap();
        else await page.keyboard.press(key);
        assert.equal(await slot.getAttribute('aria-pressed'),'true');
        assert.ok((await page.locator('#status').textContent()).includes('bearing '+bearing+' degrees'));
        if(name==='mi')assert.equal((await destination()).href,'https://mi.fivsevn.com/');
        if(name==='SbS0021'){
          assert.ok(await button(/SbS0021 reserved/).isDisabled());
          assert.equal(await link.count(),0);
        }
      }
      await press('Open Y.29');
      assert.equal((await destination()).hostname,'y29.fivsevn.com');
      await press('Return to FS-57');
      await press('Return to 57store');
      await assertEntrance(page);
      assert.deepEqual(errors,[]);
    });
  }

  for(const javaScriptEnabled of [true,false]){
    await t.test(`Receipt, SYS and CCTV by direct URL (JS ${javaScriptEnabled})`,async t=>{
      const context=await browser.newContext({javaScriptEnabled,viewport:{width:375,height:667}});
      t.after(()=>context.close());
      await context.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
      const page=await context.newPage(),errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      for(const module of ['receipt','cctv','sys']){
        await page.goto(origin+'/'+module+'/');
        assert.ok(await page.locator('body.store-'+module).innerText());
        const exit=module==='receipt'?'a.receipt-store-return':'.store-session a';
        assert.equal(await page.locator(exit).getAttribute('href'),'/');
      }
      await Promise.all([page.waitForURL(origin+'/cctv/'),page.locator('.store-module-select a[href="/cctv/"]').click()]);
      assert.equal(await page.locator('body.store-cctv').count(),1);
      assert.deepEqual(errors,[]);
    });
  }

  await t.test('Links lose underlines while their individual authored colors remain',async t=>{
    const context=await browser.newContext({viewport:{width:375,height:667}});
    t.after(()=>context.close());
    await context.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
    const page=await context.newPage();
    const rgb=hex=>'rgb('+hex.slice(1).match(/../g).map(component=>parseInt(component,16)).join(', ')+')';
    for(const route of ['/receipt/','/sys/','/cctv/','/cache/','/fragment/']){
      await page.goto(origin+route,{waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>[...document.querySelectorAll('link[rel=stylesheet]')].every(link=>link.sheet));
      const result=await page.evaluate(()=>{
        const rootStyle=getComputedStyle(document.documentElement);
        const secondary=rootStyle.getPropertyValue('--wp--preset--color--secondary').trim();
        const contrast=rootStyle.getPropertyValue('--wp--preset--color--contrast').trim();
        const anchors=[...document.querySelectorAll('body a[href]')].filter(anchor=>anchor.textContent.trim());
        const shared=[...document.querySelectorAll('link[rel=stylesheet]')].filter(link=>new URL(link.href).pathname==='/site-assets/links.css');
        const links=anchors.map(anchor=>({
          text:anchor.textContent.replace(/\s+/g,' ').trim().slice(0,80),href:anchor.getAttribute('href'),
          color:getComputedStyle(anchor).color,decoration:getComputedStyle(anchor).textDecorationLine
        }));
        shared.forEach(link=>{link.disabled=true});
        links.forEach((link,index)=>{link.authoredColor=getComputedStyle(anchors[index]).color});
        shared.forEach(link=>{link.disabled=false});
        return {secondary,contrast,sharedStylesheet:shared.length===1,links};
      });
      assert.match(result.secondary,/^#[\da-f]{6}$/i);
      assert.match(result.contrast,/^#[\da-f]{6}$/i);
      assert.equal(result.sharedStylesheet,true,`${route} loads the shared text-link stylesheet`);
      if(route!=='/fragment/')assert.ok(result.links.length,`${route} exercises authored text anchors`);
      for(const link of result.links){
        assert.equal(link.color,link.authoredColor,`${route} ${link.text}: preserve its authored color`);
        assert.equal(link.decoration,'none',`${route} ${link.text}: no underline`);
      }
      if(route==='/sys/'||route==='/cctv/'){
        const dayLinks=result.links.filter(link=>link.text==='DAY SHIFT');
        assert.equal(dayLinks.length,1,'The original DAY SHIFT link remains');
        assert.equal(new URL(dayLinks[0].href,origin).hostname,'57dayshift.wordpress.com');
        assert.equal(dayLinks[0].color,rgb(result.contrast),'DAY SHIFT retains its original gray');
        assert.equal(await page.locator('.store-session a').evaluate(anchor=>getComputedStyle(anchor).color),rgb(result.secondary),'EXIT retains its existing green');
        assert.deepEqual(await page.locator('.store-terminal-header .store-module-row').evaluateAll(rows=>rows.map(row=>({tag:row.tagName,linked:row.matches('a')||Boolean(row.querySelector('a'))}))),[{tag:'P',linked:false},{tag:'P',linked:false}]);
        const day=page.getByRole('link',{name:'DAY SHIFT',exact:true});await day.hover();
        const hovered=await day.evaluate(anchor=>({color:getComputedStyle(anchor).color,decoration:getComputedStyle(anchor).textDecorationLine}));
        assert.equal(hovered.color,rgb(result.contrast),'DAY SHIFT keeps its original gray while hovered');
        assert.equal(hovered.decoration,'none','DAY SHIFT has no underline while hovered');
      }
      if(route==='/receipt/'){
        const returning=page.locator('a.receipt-store-return');
        const state=await returning.evaluate(anchor=>{
          const line=anchor.closest('p'),walker=document.createTreeWalker(line,NodeFilter.SHOW_TEXT),brackets=[];
          for(let node=walker.nextNode();node;node=walker.nextNode()){
            const characters=node.textContent.replace(/[^\[\]]/g,'');
            if(characters)brackets.push({characters,inside:anchor.contains(node),color:getComputedStyle(node.parentElement).color});
          }
          return {text:anchor.textContent.trim(),line:line.textContent,brackets,color:getComputedStyle(anchor).color};
        });
        assert.equal(state.text,'STORE','Only STORE belongs to the return hyperlink');
        assert.match(state.line,/\[\s*STORE\s*\]/);
        assert.equal(state.brackets.map(part=>part.characters).join(''),'[]');
        assert.ok(state.brackets.every(part=>!part.inside&&part.color==='rgb(255, 255, 255)'),'Both white brackets remain outside the link');
        assert.equal(state.color,rgb(result.secondary),'STORE keeps its existing green');
        await returning.hover();
        const hovered=await returning.evaluate(anchor=>({color:getComputedStyle(anchor).color,decoration:getComputedStyle(anchor).textDecorationLine}));
        assert.equal(hovered.color,rgb(result.secondary),'STORE remains green while hovered');
        assert.equal(hovered.decoration,'none','STORE remains without an underline while hovered');
      }
    }
  });

});
