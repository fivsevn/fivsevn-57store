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
  const open=async(options={})=>{
    const context=await browser.newContext(options),page=await context.newPage(),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(origin+'/',{waitUntil:'networkidle'});
    return {context,page,errors};
  };

  // Independent landmarks in the 1902 × 827 illustration.
  const targets=[
    ['entrance','/street/',496,676],
    ['receipt','/receipt/',903,563],
    ['flux','https://flux.fivsevn.com/',1058,73],
    ['savour','https://savour.fivsevn.com/',1233,674],
    ['sys','/sys/',1521,604],
  ];

  for(const [width,height] of [[320,568],[390,844],[768,1024],[1280,720],[1440,900]]){
    await t.test(`Street round trip at ${width}px`,async t=>{
      const context=await browser.newContext({viewport:{width,height},javaScriptEnabled:width!==320});
      t.after(()=>context.close());
      const page=await context.newPage();
      await page.goto(origin+'/');
      await Promise.all([page.waitForURL(origin+'/street/'),page.locator('a[data-object="entrance"]').click()]);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'No horizontal overflow on the street');
      assert.match(await page.locator('image#store-threshold').getAttribute('href'),/^\/store\/assets\/room-[a-f0-9]{12}\.png$/);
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
      assert.equal(await page.locator('body.store-home').count(),1);
    });

    await t.test(`Storefront links, layout and keyboard at ${width}px`,async t=>{
      const {context,page,errors}=await open({viewport:{width,height},reducedMotion:'reduce'});
      t.after(()=>context.close());
      if([390,1280].includes(width)){
        // Temporary visual proof of the local storefront in the CI browser.
        const proof=await page.screenshot({type:'jpeg',quality:76,fullPage:true});
        for(const chunk of proof.toString('base64').match(/.{1,3000}/g))console.log('Proof-'+width+' '+chunk);
      }
      const image=page.locator('img#shop');
      assert.match(await page.locator('h1').innerText(),/五月七日便利店/);
      assert.match(await page.locator('time').innerText(),/^\d\d:\d\d:\d\d$/);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      assert.deepEqual(await image.evaluate(el=>[el.naturalWidth,el.naturalHeight]),[1902,827]);
      assert.equal(await page.locator('nav a').count(),targets.length);
      const layout=await page.locator('nav a').evaluateAll(links=>links.map(link=>{
        const {x,y,width,height}=link.getBoundingClientRect();
        return {x,y,width,height};
      }));
      assert.equal(new Set(layout.map(box=>box.y)).size,width<=600?5:1);
      assert.ok(layout.every(b=>b.width>=44 && b.height>=44));
      // A clickable but misplaced link must fail. Check specific ink landmarks,
      // independent of both the label and its CSS hit area.
      const objectAt=(x,y)=>image.evaluate((img,[x,y])=>{
        const rect=img.getBoundingClientRect();
        return document.elementFromPoint(rect.x+x*rect.width/img.naturalWidth,
          rect.y+y*rect.height/img.naturalHeight)?.closest('a')?.dataset.object || null;
      },[x,y]);
      for(const [key,href,x,y] of targets){
        const link=page.locator('a[data-object="'+key+'"]');
        assert.equal(await link.getAttribute('href'),href);
        assert.ok(await link.getAttribute('aria-label'));
        assert.equal(await objectAt(x,y),key,'Illustration landmark: '+key);
      }
      assert.equal(await objectAt(535,115),null,'Blank sky does not navigate');
      for(const [key] of targets){
        const link=page.locator('a[data-object="'+key+'"]');
        await page.keyboard.press('Tab');
        assert.equal(await link.evaluate(el=>el===document.activeElement),true,'Tab order: '+key);
        assert.notEqual(await link.evaluate(el=>getComputedStyle(el).outlineStyle),'none');
        assert.equal(await link.locator('.spot').evaluate(el=>getComputedStyle(el,'::after').opacity),'1');
      }
      assert.deepEqual(errors,[]);
    });
  }

  await t.test('Touch navigation on the artwork without contacting external sites',async t=>{
    const {context,page}=await open({viewport:{width:375,height:667},hasTouch:true});
    t.after(()=>context.close());
    await context.route('https://*.fivsevn.com/**',route=>route.fulfill({status:200,contentType:'text/html',body:'OK'}));
    for(const [key,href,x,y] of targets){
      await page.goto(origin+'/');
      const box=await page.locator('img#shop').boundingBox();
      const url=new URL(href,origin).href;
      await Promise.all([page.waitForURL(url),page.touchscreen.tap(box.x+box.width*x/1902,box.y+box.height*y/827)]);
      assert.equal(page.url(),url,key);
    }
  });

  await t.test('Receipt and SYS navigate directly, with CCTV reached inside SYS',async t=>{
    const {context,page,errors}=await open({viewport:{width:375,height:667}});
    t.after(()=>context.close());
    assert.deepEqual(await page.locator('nav a[href]').evaluateAll(anchors=>anchors.map(a=>a.getAttribute('href')).sort()),targets.map(([,href])=>href).sort());
    assert.equal(await page.locator('[data-object="cctv"], .room-console').count(),0,'The office has one directly linked computer');
    for(const destination of ['/receipt/','/sys/']){
      await page.goto(origin+'/',{waitUntil:'networkidle'});
      await Promise.all([page.waitForURL(origin+destination),page.locator(`nav a[href="${destination}"]`).click()]);
      assert.ok(await page.locator('body').innerText());
    }
    await Promise.all([page.waitForURL(origin+'/cctv/'),page.locator('.store-module-select a[href="/cctv/"]').click()]);
    assert.equal(await page.locator('body.store-cctv').count(),1,'The existing terminal selector retains CCTV access');
    assert.deepEqual(errors,[]);
  });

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

  await t.test('Reduced motion removes transitions on the illustration and guide',async t=>{
    const {context,page}=await open({viewport:{width:375,height:667},reducedMotion:'reduce'});
    t.after(()=>context.close());
    const timings=await page.locator('.destinations a').evaluateAll(links=>links.flatMap(link=>[
      getComputedStyle(link.querySelector('svg')).transitionDuration,
      getComputedStyle(link.querySelector('.spot'),'::after').transitionDuration
    ]));
    assert.ok(timings.length && timings.every(duration=>duration==='0s'));
  });

  await t.test('Direct SYS and its CCTV selector work without JavaScript',async t=>{
    const context=await browser.newContext({javaScriptEnabled:false,viewport:{width:375,height:667}});
    t.after(()=>context.close());
    const page=await context.newPage();await page.goto(origin+'/');
    assert.equal(await page.locator('.clock').isVisible(),false);
    assert.equal(await page.locator('nav a[href]').count(),targets.length);
    assert.equal(await page.locator('nav a[href="/cctv/"]').count(),0);
    for(const destination of ['/receipt/','/sys/']){
      await page.goto(origin+'/');
      await Promise.all([page.waitForURL(origin+destination),page.locator(`nav a[href="${destination}"]`).click()]);
    }
    await Promise.all([page.waitForURL(origin+'/cctv/'),page.locator('.store-module-select a[href="/cctv/"]').click()]);
    assert.equal(await page.locator('body.store-cctv').count(),1);
  });
});
