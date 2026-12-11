'use strict';

// Version 3 daily generator. Days 1–268 use the unchanged legacy generator.
const SnakedleEngine = (function createEngine() {
    const FIRST_DAY = 269;
    const DIRS = ['U','R','D','L'];
    const INF = 30000;
    const CACHE = new Map();
    function rng(seed) {
        let t = seed >>> 0;
        return () => {
            t = (t + 0x6D2B79F5) >>> 0;
            let r = Math.imul(t ^ (t >>> 15), 1 | t);
            r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
            return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
        };
    }
    const randomInt = (r,n) => Math.floor(r()*n);
    function shuffle(a,r) {
        a = a.slice();
        for (let i=a.length-1;i>0;i--) {
            const j=randomInt(r,i+1);
            [a[i],a[j]]=[a[j],a[i]];
        }
        return a;
    }
    function dayConfig(day) {
        const r=rng(Math.imul(day,0x9e3779b1)^0x34f18a72);
        const t=r();
        const target=t<0.08?0:t<0.40?1:t<0.86?2:3;
        const s=r();
        const mapSize=s<0.52?8:s<0.90?9:10;
        const fruitCount=8+randomInt(r,mapSize===8?4:4);
        const density=0.25+r()*0.13;
        const wallCount=Math.min(30,Math.floor(mapSize*mapSize/2)-fruitCount,Math.round(mapSize*mapSize*density));
        return {target,params:{mapSize,fruitCount,wallCount}};
    }
    function adjacency(n) {
        if(CACHE.has(n))return CACHE.get(n);
        const a=Array.from({length:n*n},(_,i)=>[
            i>=n?i-n:-1,i%n<n-1?i+1:-1,i<n*(n-1)?i+n:-1,i%n>0?i-1:-1
        ]);
        CACHE.set(n,a);return a;
    }
    function makeCandidate(params,r,kind) {
        const n=params.mapSize, a=adjacency(n), all=Array.from({length:n*n},(_,i)=>i);
        const wall=new Set();
        const transpose=r()<0.5, flipX=r()<0.5, flipY=r()<0.5;
        function put(x,y) {
            if(transpose)[x,y]=[y,x];
            if(flipX)x=n-1-x;
            if(flipY)y=n-1-y;
            if(x>=0&&y>=0&&x<n&&y<n&&wall.size<params.wallCount)wall.add(y*n+x);
        }
        if(kind===0) {
            const x=2+randomInt(r,n-4),g=1+randomInt(r,n-2),g2=(g+2+randomInt(r,n-3))%n;
            for(let y=0;y<n;y++)if(y!==g&&y!==g2)put(x,y);
            const y=2+randomInt(r,n-4),gap=randomInt(r,n-x-1)+x+1;
            for(let i=x+1;i<n;i++)if(i!==gap)put(i,y);
        } else if(kind===1) {
            const x=2+randomInt(r,2),y=2+randomInt(r,2);
            const w=2+randomInt(r,2),h=2+randomInt(r,2);
            for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)put(i,j);
            for(let i=0;i<2+randomInt(r,2);i++)put(i,n-3);
        } else if(kind===2) {
            for(let y=1;y<n-1;y+=2) {
                const fromLeft=((y-1)/2)%2===0;
                const len=2+randomInt(r,Math.max(1,n-4));
                for(let i=0;i<len;i++)put(fromLeft?i:n-1-i,y);
            }
        } else if(kind===3) {
            // Small loops attached to a shared corridor, with two possible entrances.
            const x=2+randomInt(r,2), y=2+randomInt(r,2);
            for(let j=0;j<n-1;j++)if(j!==y&&j!==y+2)put(x,j);
            for(let i=x+1;i<n-1;i++)if(i!==x+2)put(i,y+1);
            for(let j=y+2;j<n;j++)if(j!==n-2)put(n-3,j);
        } else if(kind===4) {
            // Parallel dividers with offset gaps and a loop around either end.
            const x=2+randomInt(r,2), y=2+randomInt(r,n-4);
            for(let j=1;j<n-1;j++)if(j!==y)put(x,j);
            for(let j=1;j<n-1;j++)if(j!==(y+2)%(n-2)+1)put(x+3,j);
            for(let i=x+1;i<x+3;i++)put(i,n-2);
        }
        for(const c of shuffle(all,r)){
            if(wall.size>=params.wallCount)break;
            wall.add(c);
        }
        const blocked=new Uint8Array(n*n);
        for(const c of wall)blocked[c]=1;
        const seen=new Uint8Array(n*n);
        let largest=[];
        for(const c of all){
            if(blocked[c]||seen[c])continue;
            const q=[c];seen[c]=1;
            for(let i=0;i<q.length;i++)for(const v of a[q[i]])if(v>=0&&!blocked[v]&&!seen[v]){seen[v]=1;q.push(v);}
            if(q.length>largest.length)largest=q;
        }
        if(largest.length<params.fruitCount+2||largest.length<n*n-params.wallCount-4)return null;
        const heads=largest.filter(c=>a[c].filter(v=>v>=0&&!blocked[v]).length>=2);
        if(!heads.length)return null;
        const startLength=params.startLength;
        let body=null;
        for(let tries=0;tries<8&&!body;tries++){
            const head=heads[randomInt(r,heads.length)];
            const path=[head];
            while(path.length<startLength){
                const options=a[path[path.length-1]].filter(v=>v>=0&&!blocked[v]&&!path.includes(v));
                if(!options.length)break;
                path.push(options[randomInt(r,options.length)]);
            }
            if(path.length===startLength&&a[head].some(v=>v>=0&&!blocked[v]&&!path.slice(0,-1).includes(v)&&(startLength!==2||v!==path[1])))body=path;
        }
        if(!body)return null;
        const pool=shuffle(largest.filter(c=>!body.includes(c)),r);
        // Favor transit cells and tight loops, but keep randomized placements.
        if(r()<0.70){
            const priority=new Map(pool.map(c=>[c,r()+0.40*(a[c].filter(v=>v>=0&&!blocked[v]).length===2)]));
            pool.sort((a,b)=>priority.get(b)-priority.get(a));
        }
        let fruits=[],ends=0;
        for(const c of pool){
            const leaf=a[c].filter(v=>v>=0&&!blocked[v]).length===1;
            if(leaf&&ends)continue;
            if(leaf)ends++;
            fruits.push(c);
            if(fruits.length===params.fruitCount)break;
        }
        if(fruits.length!==params.fruitCount)return null;
        return {n,body,fruits,walls:[...wall].sort((a,b)=>a-b),layout:['Chambers','Central obstacles','Staggered corridors','Shared bottlenecks','Offset loops','Random'][kind]};
    }
    function prepare(p) {
        const {n,fruits,body}=p, a=adjacency(n), total=n*n, m=fruits.length, size=1<<m, full=size-1;
        const blocked=new Uint8Array(total), fruitBits=new Int32Array(total);
        for(const c of p.walls)blocked[c]=1;
        fruits.forEach((c,i)=>fruitBits[c]=1<<i);
        const next=a.map(row=>row.map(c=>c>=0&&!blocked[c]?c:-1));
        const distances=fruits.map(f=>{
            const d=new Int16Array(total);d.fill(INF);d[f]=0;
            const q=[f];
            for(let i=0;i<q.length;i++)for(const v of next[q[i]])if(v>=0&&d[v]===INF){d[v]=d[q[i]]+1;q.push(v);}
            return d;
        });
        if(distances.some(d=>d[body[0]]===INF))return null;
        const counts=new Uint8Array(size);
        for(let i=1;i<size;i++)counts[i]=counts[i>>1]+(i&1);
        const lengths=Array.from({length:m+1},(_,i)=>(2**(2*(i+body.length-1)))-1);
        const memo=new Int16Array(m*size);memo.fill(-1);
        function route(i,mask){
            if(!mask)return 0;
            const idx=i*size+mask;
            if(memo[idx]>=0)return memo[idx];
            let best=INF;
            for(let b=mask;b;b&=b-1){
                const bit=b&-b,j=31-Math.clz32(bit);
                best=Math.min(best,distances[j][fruits[i]]+route(j,mask^bit));
            }
            memo[idx]=best;return best;
        }
        const partialMemo=new Map();
        function partial(i,mask,k){
            if(k===0)return 0;
            if(k===counts[mask])return route(i,mask);
            const id=(k*m+i)*size+mask;
            const cached=partialMemo.get(id);
            if(cached!==undefined)return cached;
            let best=INF;
            for(let b=mask;b;b&=b-1){
                const bit=b&-b,j=31-Math.clz32(bit);
                best=Math.min(best,distances[j][fruits[i]]+partial(j,mask^bit,k-1));
            }
            partialMemo.set(id,best);return best;
        }
        function bound(head,mask,k=counts[mask]){
            if(k===0)return 0;
            let best=INF;
            for(let b=mask;b;b&=b-1){
                const bit=b&-b,i=31-Math.clz32(bit);
                best=Math.min(best,distances[i][head]+partial(i,mask^bit,k-1));
            }
            return best;
        }
        let shape=0;
        for(let i=body.length-2;i>=0;i--)shape=shape*4+a[body[i]].indexOf(body[i+1]);
        const start={body:body.slice(),mask:0,shape,g:0,parent:null,dir:-1};
        const key=(head,mask,shape)=>shape*1048576+mask*128+head;
        function step(s,d){
            const head=next[s.body[0]][d];
            if(head<0)return null;
            const bit=fruitBits[head]&~s.mask,mask=s.mask|bit;
            const len=s.body.length,limit=bit?len:len-1;
            if(len===2&&head===s.body[1])return null;
            for(let i=0;i<limit;i++)if(s.body[i]===head)return null;
            const shape=(s.shape*4+((d+2)&3))%(lengths[counts[mask]]+1);
            return {head,mask,shape,key:key(head,mask,shape),limit};
        }
        function materialize(s,t,d){
            return {body:[t.head,...s.body.slice(0,t.limit)],mask:t.mask,shape:t.shape,g:s.g+1,parent:s,dir:d};
        }
        return {p,m,full,start,step,materialize,bound,key,counts,distances,fruitBits};
    }
    function movesOf(s){
        const moves=[];
        for(;s.parent;s=s.parent)moves.push(DIRS[s.dir]);
        return moves.reverse();
    }
    function solve(e,goal=e.m,maxMoves=e.p.n*e.p.n,maxSearch=25000,weight=1,initial=e.start){
        const h0=e.bound(initial.body[0],e.full^initial.mask,Math.max(0,goal-e.counts[initial.mask]));
        if(initial.g+h0>maxMoves)return {count:Infinity,expanded:0,exhausted:true};
        const heap=[],best=new Map();
        const less=(a,b)=>a.f<b.f||(a.f===b.f&&(a.g>b.g||(a.g===b.g&&a.seq<b.seq)));
        function push(s){
            let i=heap.length;heap.push(s);
            while(i){const p=(i-1)>>1;if(!less(s,heap[p]))break;heap[i]=heap[p];i=p;}
            heap[i]=s;
        }
        function pop(){
            const top=heap[0],s=heap.pop();
            if(heap.length){
                let i=0;
                while(i*2+1<heap.length){
                    let j=i*2+1;if(j+1<heap.length&&less(heap[j+1],heap[j]))j++;
                    if(!less(heap[j],s))break;
                    heap[i]=heap[j];i=j;
                }
                heap[i]=s;
            }
            return top;
        }
        let seq=0,expanded=0;
        const start={...initial,f:initial.g+weight*h0,seq:seq++};
        start.key=e.key(start.body[0],start.mask,start.shape);best.set(start.key,start.g);push(start);
        while(heap.length){
            const s=pop();
            if(best.get(s.key)!==s.g)continue;
            if(e.counts[s.mask]>=goal)return {count:s.g,moves:movesOf(s),expanded,exhausted:true};
            if(expanded>=maxSearch)return {count:Infinity,expanded,exhausted:false};
            expanded++;
            for(let d=0;d<4;d++){
                const t=e.step(s,d);if(!t)continue;
                const g=s.g+1;
                if(g>maxMoves||(best.get(t.key)??Infinity)<=g)continue;
                const h=e.bound(t.head,e.full^t.mask,Math.max(0,goal-e.counts[t.mask]));
                if(g+h>maxMoves)continue;
                best.set(t.key,g);push({...e.materialize(s,t,d),key:t.key,f:g+weight*h,seq:seq++});
            }
        }
        return {count:Infinity,expanded,exhausted:true};
    }
    function greedy(e,order,lookahead){
        let s=e.start;
        for(let k=0;k<e.m;k++){
            const q=[s],seen=new Set([e.key(s.body[0],s.mask,s.shape)]);
            let chosen=null,best=Infinity,nearest=Infinity;
            for(let i=0;i<q.length&&i<1200;i++){
                const cur=q[i],depth=cur.g-s.g;
                if(depth>=nearest+(lookahead?3:0))break;
                for(const d of order){
                    const t=e.step(cur,d);
                    if(!t||seen.has(t.key))continue;
                    seen.add(t.key);
                    const next=e.materialize(cur,t,d);
                    if(next.mask!==s.mask){
                        nearest=Math.min(nearest,depth+1);
                        let score=depth+1;
                        if(lookahead&&next.mask!==e.full){
                            let dist=INF;
                            for(let b=e.full^next.mask;b;b&=b-1)dist=Math.min(dist,e.distances[31-Math.clz32(b&-b)][t.head]);
                            score+=dist;
                        }
                        if(score<best){best=score;chosen=next;}
                        if(!lookahead)break;
                    }else q.push(next);
                }
                if(chosen&&!lookahead)break;
            }
            if(!chosen)return null;
            s=chosen;
        }
        return s.g;
    }
    function classify(optimal,relaxed,greedies){
        const valid=greedies.filter(Number.isFinite);
        const best=valid.length?Math.min(...valid):null;
        const gap=best===null?null:best-optimal;
        const bodyGap=optimal-relaxed;
        const failures=greedies.length-valid.length;
        const score=(gap===null?8:gap)+Math.min(bodyGap,6)*0.45+failures*0.65;
        const tier=gap!==null&&gap<=1?0:gap!==null&&gap<5?1:gap!==null&&gap<10?2:gap===null?(bodyGap>=4?3:2):3;
        return {tier,score,greedyBest:best,greedyGap:gap,bodyGap,greedyFailures:failures,greedyResults:greedies,relaxed};
    }
    function fallback(params,day){
        const n=params.mapSize,path=[];
        for(let y=0;y<n;y++)for(let j=0;j<n;j++)path.push(y*n+(y%2?n-1-j:j));
        const l=params.startLength,body=path.slice(0,l).reverse(),fruits=path.slice(l,l+params.fruitCount);
        const walls=shuffle(path.slice(l+params.fruitCount),rng(day^0x2a719cd3)).slice(0,params.wallCount);
        return {n,body,fruits,walls,layout:'Fallback'};
    }
    function refine(p,r){
        const next={...p,body:p.body.slice(),fruits:p.fruits.slice(),walls:p.walls.slice()};
        const occupied=new Set([...next.body,...next.fruits,...next.walls]);
        const free=Array.from({length:p.n*p.n},(_,i)=>i).filter(i=>!occupied.has(i));
        if(!free.length)return null;
        const fruit=r()<0.65;
        const list=fruit?next.fruits:next.walls;
        list[randomInt(r,list.length)]=free[randomInt(r,free.length)];
        if(!fruit)next.walls.sort((a,b)=>a-b);
        return next;
    }
    function evaluate(e,opt,relaxed,g,approx,probeBudget=1200){
        const bodyGap=opt.count-relaxed;
        const best=Math.min(...g.filter(Number.isFinite),...approx.filter(Number.isFinite));
        const gap=Number.isFinite(best)?best-opt.count:null;
        const hardGap=gap===null?10:Math.min(12,gap);
        let deceptive=0,probes=0,expanded=0,firstTrap=null;
        let cur=e.start;
        // Test plausible competing branches along an optimal route, not immediate collisions.
        for(let i=0;i<opt.moves.length;i++){
            const d=DIRS.indexOf(opt.moves[i]);
            if(probes<5&&expanded<probeBudget&&i>=2&&e.counts[cur.mask]<=e.m-3){
                for(let j=0;j<4;j++){
                    if(j===d||probes>=5||expanded>=probeBudget)continue;
                    const t=e.step(cur,j);if(!t)continue;
                    if(cur.g+1+e.bound(t.head,e.full^t.mask)>opt.count)continue;
                    const alt=e.materialize(cur,t,j);
                    // A forced immediate crash is not a deceptive branch.
                    if(![0,1,2,3].some(k=>e.step(alt,k)))continue;
                    const test=solve(e,e.m,opt.count,Math.min(300,probeBudget-expanded),1,alt);
                    probes++;expanded+=test.expanded;
                    if(test.exhausted&&!Number.isFinite(test.count)){
                        deceptive++;
                        if(firstTrap===null)firstTrap=i+1;
                    }
                }
            }
            const t=e.step(cur,d);cur=e.materialize(cur,t,d);
        }
        const score=Math.round((bodyGap*1.6+hardGap*1.15+deceptive*2+Math.min(5,opt.count/12))*10)/10;
        const tier=bodyGap>=12&&score>=27?3:bodyGap>=6&&score>=15?2:bodyGap>=2||score>=8?1:0;
        return {tier,score,bodyGap,relaxed,greedyResults:g,approxResults:approx,strongGap:gap,deceptive,probes,firstTrap,probeExpanded:expanded};
    }
    function generate(day,override=null){
        const cfg=dayConfig(day),params=override||cfg.params,target=cfg.target;
        const r=rng(Math.imul(day,0x85ebca6b)^0x5ddae361);
        const startLength=Math.min(17-params.fruitCount,target===0?2+randomInt(r,2):4+randomInt(r,target===3?4:3));
        const settings={...params,startLength};
        let chosen=null,bestRank=-Infinity,totalExpanded=0,attempts=0;
        const budget=90000;
        const minGap=[0,5,9,15][target];
        const targetScore=[0,14,23,34][target];
        for(let attempt=0;attempt<(chosen?55:100)&&totalExpanded<(chosen?budget:budget+20000);attempt++){
            attempts++;
            const recovery=attempt>=55||totalExpanded>=budget;
            const length=recovery?Math.max(2,startLength-2-Math.floor((attempt-55>0?attempt-55:0)/12)):startLength;
            const workLimit=recovery?budget+20000:budget;
            const p=chosen&&attempt%3===2?refine(chosen.p,r):makeCandidate({...settings,startLength:length},r,randomInt(r,6));
            if(!p)continue;
            const e=prepare(p);
            if(!e)continue;
            const relaxed=e.bound(p.body[0],e.full);
            if(relaxed>p.n*p.n)continue;
            const cap=Math.min(6500,workLimit-totalExpanded);
            const optimal=solve(e,e.m,p.n*p.n,cap);
            totalExpanded+=optimal.expanded;
            if(!Number.isFinite(optimal.count))continue;
            const bodyGap=optimal.count-relaxed;
            if(chosen&&target>0&&bodyGap<Math.max(0,chosen.difficulty.bodyGap-4))continue;
            const approx=[];
            if(totalExpanded<workLimit){
                for(const weight of [3,6]){
                    const result=solve(e,e.m,p.n*p.n,Math.min(650,workLimit-totalExpanded),weight);
                    totalExpanded+=result.expanded;
                    approx.push(Number.isFinite(result.count)?result.count:null);
                    if(totalExpanded>=workLimit)break;
                }
            }
            const g=[greedy(e,[0,1,2,3],false),greedy(e,[2,3,0,1],false),greedy(e,[1,0,3,2],true)];
            const difficulty=evaluate(e,optimal,relaxed,g,approx,Math.min(1200,Math.max(0,workLimit-totalExpanded)));
            totalExpanded+=difficulty.probeExpanded;
            const rank=target===0?-difficulty.score:difficulty.score+Math.min(bodyGap,24)*0.4;
            if(rank>bestRank){chosen={p,optimal,difficulty};bestRank=rank;}
            const tricky=difficulty.deceptive>=2||difficulty.strongGap===null||difficulty.strongGap>=4;
            if(target===0?difficulty.tier===0:bodyGap>=minGap&&difficulty.score>=targetScore&&(target<2||tricky))break;
        }
        if(!chosen){
            const p=fallback(settings,day),e=prepare(p),optimal=solve(e);
            chosen={p,optimal,difficulty:evaluate(e,optimal,optimal.count,[optimal.count],[optimal.count],0)};
        }
        const {p,optimal,difficulty}=chosen;
        const point=i=>({x:i%p.n,y:Math.floor(i/p.n)});
        return {snakeStart:p.body.map(point),fruits:p.fruits.map(point),walls:p.walls.map(point),optimalMoves:{count:optimal.count,moves:optimal.moves},parameters:params,difficulty:{...difficulty,target,layout:p.layout,attempts,expanded:totalExpanded}};
    }
    function invertedBudget(map,requested){
        const n=map.parameters.mapSize,id=c=>c.y*n+c.x;
        const p={n,body:map.snakeStart.map(id),fruits:map.fruits.map(id),walls:map.walls.map(id)};
        const e=prepare(p),opt=map.optimalMoves.count;
        if(!e||!Number.isInteger(opt)||opt<2)throw new Error('Invalid Inverted Snakedle map');
        const initial=Math.max(1,Math.min(opt-1,requested));
        const route=map.optimalMoves.moves||[];
        const prefix=[0];let s=e.start;
        for(const d of route){
            const i=DIRS.indexOf(d),t=e.step(s,i);
            s=e.materialize(s,t,i);prefix.push(e.counts[s.mask]);
        }
        const limits=[initial,Math.min(opt-1,initial+2),Math.min(opt-1,initial+5),opt-1,Math.max(1,Math.floor(initial/2))];
        for(const limit of new Set(limits)){
            const lower=prefix[Math.min(limit,prefix.length-1)];
            let upper=e.m-1;
            while(upper>lower&&e.bound(p.body[0],e.full,upper)>limit)upper--;
            let capped=false;
            for(let k=upper;k>lower;k--){
                const result=solve(e,k,limit,18000);
                if(Number.isFinite(result.count))return {moveLimit:limit,maxCollectableFruits:k,solveMoves:result.moves};
                if(!result.exhausted){capped=true;break;}
            }
            if(!capped&&lower>0)return {moveLimit:limit,maxCollectableFruits:lower,solveMoves:route.slice(0,limit)};
        }
        // A shortest route to the first fruit cannot collect two fruits.
        const first=solve(e,1,opt-1,18000);
        if(Number.isFinite(first.count)&&first.count>0)return {moveLimit:first.count,maxCollectableFruits:1,solveMoves:first.moves};
        // One move is always cheap to certify, even if all longer searches hit their caps.
        const one=solve(e,1,1,16);
        return {moveLimit:1,maxCollectableFruits:Number.isFinite(one.count)?1:0,solveMoves:one.moves||[]};
    }
    function inverted(day,map){
        const opt=map.optimalMoves.count;
        const r=rng(Math.imul(day,0x27d4eb2d)^0x6e4a1b55);
        const initial=opt-randomInt(r,Math.floor(opt/2)+1);
        return {...map,...invertedBudget(map,initial)};
    }
    function generateAsync(day,override=null,isInverted=false){
        if(typeof Worker==='undefined'||location.protocol==='file:'){
            return Promise.resolve().then(()=>{const map=generate(day,override);return isInverted?inverted(day,map):map;});
        }
        return new Promise((resolve,reject)=>{
            const worker=new Worker('assets/snakedle-engine-v3.js?v=inverted2');
            worker.onmessage=({data})=>{worker.terminate();if(data.error)reject(new Error(data.error));else resolve(data.map);};
            worker.onerror=event=>{worker.terminate();reject(new Error(event.message||'Snakedle worker failed'));};
            worker.postMessage({day,override,isInverted});
        });
    }
    return {FIRST_DAY,dayConfig,generate,generateAsync,inverted,invertedBudget,prepare,solve};
})();

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
    self.onmessage = ({ data: { day, override, isInverted } }) => {
        try {
            const map = SnakedleEngine.generate(day, override);
            self.postMessage({ map: isInverted ? SnakedleEngine.inverted(day, map) : map });
        } catch (error) {
            self.postMessage({ error: error.message });
        }
    };
}
