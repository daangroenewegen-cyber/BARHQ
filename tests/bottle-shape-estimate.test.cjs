const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../public/index.html'),'utf8');
const script=html.slice(html.indexOf('<script>')+8,html.indexOf('</script>',html.indexOf('<script>'))).replace('boot();','');
const api=new Function(script+`
  db=fresh();
  return {bottleSvg,bottleGuide,bottleHeightAtVolume,bottleVolumeAtHeight,bottleFillModel,bottleDiameterProfile,changeBottleAmounts,refreshBottleTile,
    driver(handler){setBottleDraft=handler;return pointerBottle}};
`)();
const fixtures=[{name:'Absolut Vodka',id:'absolut',unitSize:700,unit:'ml'},{name:'Kahlúa Original',id:'kahlua',unitSize:700,unit:'ml'}];

test('the 70 cl models count liquid by changing cross-section and invert the same curve',()=>{
  let middleVolumes=[];
  for(const name of ['absolut','kahlua']){
    const coords=api.bottleDiameterProfile[name],top=coords[0][0],bottom=coords.at(-1)[0];
    assert.equal(api.bottleVolumeAtHeight(name,top,bottom,top-5),1);
    assert.equal(api.bottleVolumeAtHeight(name,top,bottom,bottom+5),0);
    const middle=api.bottleVolumeAtHeight(name,top,bottom,(top+bottom)/2);
    assert.ok(middle>.6,'The wide lower body holds more liquid than the upper half');
    middleVolumes.push(middle);
    let lastY=bottom;
    for(let i=1;i<=100;i++){
      const pct=i/100,y=api.bottleHeightAtVolume(name,top,bottom,pct);
      assert.ok(y<lastY,'Increasing volume raises the liquid');
      assert.ok(Math.abs(api.bottleVolumeAtHeight(name,top,bottom,y)-pct)<.00001);
      lastY=y;
    }
  }
  assert.notEqual(middleVolumes[0],middleVolumes[1]);
});

test('SVG rendering selects the 70 cl profile without silently applying it to other variants',()=>{
  const marked=(svg)=>svg.match(/data-fill-model="([^"]+)"/)[1];
  for(const bottle of fixtures){
    assert.equal(marked(api.bottleSvg(bottle,350,0,true)),bottle.id);
    assert.equal(marked(api.bottleSvg({...bottle,unit:'l',unitSize:.7},.35,0,true)),bottle.id);
    assert.equal(marked(api.bottleSvg({...bottle,unitSize:1000},350,0,true)),'linear');
    assert.match(api.bottleGuide(bottle),/Calibration needs measured fill marks/);
  }
  assert.equal(marked(api.bottleSvg({...fixtures[0],name:'Absolut Citron'},350,0,true)),'linear');
  assert.equal(marked(api.bottleSvg({...fixtures[1],bottleShape:'square'},350,0,true)),'linear');
});

test('drag and initial drawing use the same estimate, while saved values keep their precision',()=>{
  const sample={...fixtures[1],open:1,closed:3,bottleAmounts:[220.75],remaining:220.75};
  const svg=api.bottleSvg(sample,sample.remaining,0,true),y=Number(svg.match(/class="bottle-liquid" x="0" y="([^"]+)"/)[1]);
  const top=svg.match(/data-fill-top="([^"]+)"/)[1],bottom=svg.match(/data-fill-bottom="([^"]+)"/)[1];
  let dragged;
  const f={dataset:{capacity:'700',unit:'ml'}},tile={closest:()=>f};
  const pointer=api.driver((el,quantity)=>{assert.equal(el,tile);dragged=quantity});
  pointer({clientY:100+y*2},{getBoundingClientRect:()=>({height:288,top:100}),closest:()=>tile,dataset:{fillModel:'kahlua',fillTop:top,fillBottom:bottom}});
  assert.equal(dragged,220);
  assert.equal(sample.remaining,220.75);
  assert.equal(api.changeBottleAmounts(sample,[123.45]),true);
  assert.deepEqual(sample.bottleAmounts,[123.45]);
  assert.equal(sample.closed,3);
  assert.equal(sample.remaining,123.45);
});
