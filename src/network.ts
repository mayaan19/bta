import {pt,settings,type Point,type Road,type World} from './road/model'
import {spit} from './city/airport'
export type P=[number,number]
// Survey sheet: 5 m cells, aligned with the Alt5 coast field, north up.
export const site=([u,v]:P)=>pt(5*u-2210,5*v-3580)
export function network(){
 const w:World={roads:[],circles:[],next:1}
 function edge(t:number,a:Point,b:Point){
  const r:Road={...settings(t),a,b,id:w.next++,bumps:[],bulb:false};w.roads.push(r)
  if(t===4){r.lane=3.1;r.l.parking=r.r.parking=0;r.l.width=r.r.width=1.9}
  if(t===1)r.l.lanes=r.r.lanes=2
  return r
 }
 function route(type:number,...points:P[]){
  const nodes=points.map(site), loop=points[0].join()==points.at(-1)!.join()
  function handle(i:number,d:number){
   const c=nodes[i],before=nodes[i-1]??(loop?nodes.at(-2)!:c),after=nodes[i+1]??(loop?nodes[1]:c)
   const x=after.x-before.x,z=after.z-before.z,q=nodes[i+d],s=d*.335*Math.hypot(q.x-c.x,q.z-c.z)/Math.hypot(x,z)
   return pt(c.x,c.z,0,x*s,z*s)
  }
  return nodes.slice(1).map((_,i)=>edge(type,handle(i,1),handle(i+1,-1)))
 }
 function circle(p:P,radius=24){w.circles.push({...site(p),radius,id:w.next++})}
 function close(...ps:P[]){const roads=route(4,...ps);roads.at(-1)!.bulb=true;roads[0].bumps=[.46]}
 function collector(...ps:P[]){route(3,...ps)}
 function transit(...ps:P[]){for(const r of route(0,...ps))r.r.bus=r.l.bus=true}
 // Centro: dune road, market crescent and ferry boulevard
 collector([62,97],[77,92],[102,102],[104,127],[122,160],[147,190],[155,212],[149,224]);collector([149,224],[139,228],[110,217],[80,203],[47,191],[28,171],[45,143],[56,119],[62,97])
 transit([160,238],[149,224],[140,209],[124,196],[113,186],[91,159],[80,134],[80,111],[77,92])
 route(0,[47,191],[66,174],[91,159],[108,157],[122,160]);circle([91,159],31)
 route(3,[45,143],[63,147],[80,134],[104,127]);route(3,[80,203],[87,184],[113,186],[147,190])
 route(4,[28,171],[48,165],[63,147]);route(4,[56,119],[66,116],[80,111],[102,102]);route(4,[66,174],[87,184],[110,217]);route(4,[104,127],[100,144],[108,157]);
 // North channel: raised deck with tangent approaches and a local return loop.
 const north=route(4,[77,92],[83,76],[85,72],[86,50])
 for(const [i,r] of north.entries()){
   r.bridge="Bridge";r.a.y=[0,3.7,3.7][i];r.b.y=[3.7,3.7,0][i]
 }
 route(4,[86,50],[82.6,47],[82,42],[82.5,39],[85,37],[87.5,39],[88,42],[88,47],[86,50])
 route(4,[63,147],[66,116]);route(4,[63,147],[66,174])
 route(4,[91,159],[87,184]);route(4,[113,186],[122,160])
 route(4,[110,217],[124,196]);route(4,[140,209],[147,190])
 // Neck and eastern saline coast
 transit([160,238],[184,266],[195,295],[214,326],[225,356],[235,374],[248,393],[263,426],[272,449],[284,505],[301,539],[315,580],[327,612],[354,648],[393,683],[423,720])
 collector([272,449],[300,472],[311,490],[326,510],[363,553],[389,581],[416,618],[450,673],[468,710],[490,746],[513,783],[532,825],[552,862],[572,910],[608,953],[631,1004],[653,1050],[671,1097],[685,1140],[699,1181],[723,1228],[740,1250],[757,1273],[779,1323],[801,1360])
 route(4,[248,393],[244,410],[255,434],[272,449]);route(3,[284,505],[309,507],[326,510]);route(3,[363,553],[367,592],[383,629],[403,666],[393,683]);route(4,[354,648],[366,635],[383,629]);route(4,[315,580],[303,581],[305,608],[327,612]);
 circle([423,720],25);route(0,[423,720],[450,712],[468,710]);route(0,[423,720],[418,769],[439,808],[459,864],[481,913],[510,963],[531,1003]);
 collector([354,648],[369,688],[385,726],[408,761],[418,769]);route(3,[385,726],[423,720]);route(3,[393,683],[435,686],[450,712]);route(4,[435,686],[450,673]);route(4,[439,808],[427,831],[439,860],[459,864]);route(4,[481,913],[467,935]);
 route(4,[513,783],[496,781],[484,766]);route(4,[552,862],[535,870],[550,901],[572,910]);route(3,[481,913],[510,929]);route(4,[510,929],[510,963]);
 // Short two-way streets follow the wider shelves on either side of the spine.
 route(4,[160,238],[172,240],[187,257],[184,266])
 route(4,[195,295],[200,318],[202,333],[214,326])
 route(4,[225,356],[217,360],[225,374],[235,374])
 route(4,[244,410],[263,426])
 route(4,[272,449],[262,461],[274,493],[284,505])
 route(4,[301,539],[287,548],[290,570],[303,581]);route(4,[301,539],[315,558],[315,580])
 route(4,[305,608],[318,637],[335,651],[354,648]);route(4,[335,651],[353,695],[369,688])
 route(4,[369,688],[393,683]);route(4,[403,666],[435,686])
 route(4,[385,726],[365,732],[381,750],[408,761]);route(4,[418,769],[429,738],[450,712])
 route(4,[468,710],[471,739],[484,766]);route(4,[484,766],[490,746]);
 route(4,[513,783],[518,814],[535,870]);route(4,[518,814],[532,825]);
 route(4,[439,860],[455,895],[481,913]);route(4,[459,864],[455,895])
 route(4,[467,935],[485,961],[510,963])
 // Airport Road: the terminal frontage. Widened from a residential street to a collector, with a mid-block
 // crossing between the terminal forecourt and the public car park. One block from the roundabout and the bypass.
 const airportRoad=route(3,[485,961],[505,993])[0];airportRoad.mid=true
 route(4,[550,901],[530,917],[510,929]);route(4,[530,917],[555,930])
 // Sac Bajo spit and marina
 // Sac Bajo perimeter road. The collector that ran down the middle of the spit is re-aligned to the seaward shore
 // (spit frame: metres along the spit, metres toward the lagoon – see city/airport.ts) so the lagoon side can carry
 // the airfield. It still leaves the arterial at [484,1006] and rejoins the surveyed alignment at [322,800].
 // The airside verge is a fence line and has no footway. The 60 m close at [396,897] lay on the runway and is gone.
 const survey=(p:{x:number,z:number}):P=>[(p.x+2210)/5,(p.z+3580)/5]
 const shoreline:P[]=[[-796,-20],[-735,-40],[-590,-40],[-440,-40],[-290,-40],[-140,-40],[0,-40],[95,-30],[170,-21.5],[250,-18],[330,-17]]
 const perimeter=route(3,[484,1006],...shoreline.map(([x,y])=>survey(spit(x,y))),[322,800],[291,755],[261,705],[253,673],[239,641],[235,611],[259,600],[278,627],[281,668],[253,673]);
 for(const r of perimeter.slice(0,10))r.r.walk=false
 route(4,[235,611],[257,624],[278,627]);
 route(4,[239,641],[257,646],[281,668]);route(4,[257,624],[257,646],[253,673]);
 route(4,[257,624],[259,600])
 // Foot of the marina spur rises to a low channel bridge.
 const spur=route(3,[239,641],[218,644],[210,639],[197,618],[195,600],[185,577],[159,553],[144,526],[130,510]);
 spur[2].b.y=3.4;spur[3].a.y=3.4;spur[3].b.y=2.8;spur[4].a.y=2.8;spur[spur.length-1].bulb=true
 // Southern divided bypass. Local frame in metres; right-hand split diamond.
 const F=(s:number,t=0,h=0,a=0,b=0)=>pt(655+.4472136*s-.8944272*t,1450+.8944272*s+.4472136*t,h,.4472136*a-.8944272*b,.8944272*a+.4472136*b)
 const sheet=(p:Point):P=>[(p.x+2210)/5,(p.z+3580)/5]
 const N=sheet(F(-435)),S=sheet(F(435)),W=sheet(F(0,86)),E=sheet(F(0,-86))
 const approach=route(0,[510,929],N)[0];approach.b.hx=-25;approach.b.hz=-50;approach.a.hz=-16
 route(3,[572,910],[555,930],[577,943],[608,953]);route(0,S,[624,1114],[643,1155],[661,1197],[693,1240],[712,1266],[728,1289],[756,1322],[773,1340])
 edge(1,F(-435),F(-287,0,6.6));edge(1,F(-287,0,6.6),F(287,0,6.6));edge(1,F(287,0,6.6),F(435))
 for(const d of [1,-1]){
  edge(2,F(-175*d,8.9*d,6.6,64*d),F(-24*d,86*d,0,-43*d))
  edge(2,F(24*d,86*d,0,43*d),F(175*d,8.9*d,6.6,-64*d))
  for(const sign of [-1,1]){const a=F(-24*d*sign,86*d),b=F(0,86*d);const l=edge(3,sign===1?a:b,sign===1?b:a);l.l.lanes=0;l.l.shoulder=.75;l.r.shoulder=1.65}
 }
 route(3,W,E);route(3,W,[527,1019],[500,1041]);route(3,E,[597,978],[608,953]);
 circle([531,1003],27);route(3,[531,1003],[527,1019]);
 route(0,[531,1003],[505,993],[484,1006],[500,1041],[535,1073],[568,1109],[598,1143],[622,1188],[653,1223],[683,1256],[709,1290],[736,1317],[773,1340],[801,1360],[810,1364]);
 route(3,[510,963],[505,993]);route(3,[527,1019],[551,1044],[571,1083],[568,1109]);route(4,[535,1073],[551,1044]);close([571,1083],[555,1086]);
 route(3,[631,1004],[611,1021],[619,1050],[653,1050]);route(3,[653,1050],[644,1082],[671,1097]);route(4,[644,1082],[624,1114]);
 route(3,[568,1109],[599,1111],[624,1114]);route(3,[598,1143],[643,1155],[685,1140]);circle([643,1155],28)
 route(4,[599,1111],[615,1136],[598,1143]);route(4,[671,1097],[660,1122],[643,1155]);route(4,[622,1188],[638,1181],[661,1197],[699,1181]);route(3,[653,1223],[693,1240],[723,1228]);route(4,[709,1290],[728,1289],[757,1273]);route(3,[736,1317],[756,1322],[779,1323]);close([810,1364],[826,1384]);
 // Southern neighborhood links stop at the split diamond's frontage roads.
 route(4,[608,953],[607,984],[611,1021]);route(4,[607,984],[631,1004]);
 route(4,[619,1050],[624,1114]);route(4,[619,1050],[644,1082]);
 route(4,[500,1041],[525,1040],[551,1044]);route(4,[525,1040],[527,1019]);
 route(4,[155,212],[140,209]);route(4,[615,1136],[624,1114]);
 route(4,[643,1155],[638,1181]);route(4,[660,1122],[685,1140]);
 route(4,[683,1256],[712,1266],[740,1250]);
 route(4,[728,1289],[751,1307],[779,1323]);
 route(4,[773,1340],[779,1323]);
 // Split the inland blocks alongside the bypass, leaving its ramps grade separated.
 route(4,[510,963],[531,954],[542,978],[531,1003]);route(4,[531,954],[510,929]);
 route(4,[577,943],[567,955],[579,970],[597,978],[607,984]);
 route(4,[551,1044],[577,1059],[594,1090],[599,1111]);route(4,[571,1083],[594,1090]);
 route(4,[611,1021],[600,1036],[606,1054],[619,1050]);
 route(4,[685,1140],[671,1166],[699,1181]);
 route(4,[661,1197],[688,1208],[723,1228]);route(4,[688,1208],[699,1181]);
 // Distribute close approach tangents, retaining surveyed nodes and curvature.
 const hubs=new Map<string,Point[]>()
 for(const r of w.roads)if(r.type!==1&&r.type!==2)for(const p of [r.a,r.b]){
   const id=p.x+','+p.z;const ends=hubs.get(id)??[];ends.push(p);hubs.set(id,ends)
 }
 for(const ends of hubs.values()){
   if(ends.length<3||ends.some(p=>!p.hx&&!p.hz))continue
   const bearings=ends.map(p=>({p,a:Math.atan2(p.hz,p.hx)})).sort((a,b)=>a.a-b.a)
   const gap=Math.min(Math.PI*1.9/ends.length,1.36)
   for(let pass=0;pass<10;pass++)for(let i=0;i<ends.length;i++){
     const l=bearings[i],r=bearings[(i+1)%ends.length];const move=Math.max(0,gap-(r.a-l.a+(i===ends.length-1?2*Math.PI:0)))*.5;l.a-=move;r.a+=move
   }
   for(const {p,a} of bearings){const len=Math.hypot(p.hx,p.hz);p.hx=Math.cos(a)*len;p.hz=Math.sin(a)*len}
 }
 return w
}
