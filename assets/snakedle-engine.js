'use strict';

// Version 2 daily generator. Keep deterministic work limits and seed rules stable.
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
        const target=t<0.10?0:t<0.65?1:t<0.95?2:3;
        const s=r();
        const mapSize=s<0.53?8:s<0.92?9:10;
        let fruitCount=8+randomInt(r,mapSize===8?4:3);
        const density=0.21+r()*0.10;
        const dense=mapSize===8&&target>0&&rng(Math.imul(day,0x7feb352d)^0x5ca7a9e3)()<0.12;
        if(dense)fruitCount=12;
        const wallCount=dense?20:Math.min(30,Math.floor(mapSize*mapSize/2)-fruitCount,Math.round(mapSize*mapSize*density));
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
        const head=heads[randomInt(r,heads.length)];
        const tails=a[head].filter(v=>v>=0&&!blocked[v]);
        const tail=tails[randomInt(r,tails.length)];
        const pool=shuffle(largest.filter(c=>c!==head&&c!==tail),r);
        let fruits=[],ends=0;
        for(const c of pool){
            const leaf=a[c].filter(v=>v>=0&&!blocked[v]).length===1;
            if(leaf&&ends)continue;
            if(leaf)ends++;
            fruits.push(c);
            if(fruits.length===params.fruitCount)break;
        }
        if(fruits.length!==params.fruitCount)return null;
        return {n,body:[head,tail],fruits,walls:[...wall].sort((a,b)=>a-b),layout:['Chambers','Central obstacles','Staggered corridors','Random'][kind]};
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
        const lengths=Array.from({length:m+1},(_,i)=>(2**(2*(i+1)))-1);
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
        const shape=a[body[0]].indexOf(body[1]);
        const start={body:body.slice(),mask:0,shape,g:0,parent:null,dir:-1};
        const key=(head,mask,shape)=>shape*1048576+mask*128+head;
        function step(s,d){
            const head=next[s.body[0]][d];
            if(head<0)return null;
            const bit=fruitBits[head]&~s.mask,mask=s.mask|bit;
            const len=s.body.length,limit=bit?len:len-1;
            if(len===2&&head===s.body[1])return null;
            for(let i=0;i<limit;i++)if(s.body[i]===head)return null;
            const shape=((s.shape<<2)|((d+2)&3))&lengths[counts[mask]];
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
    function solve(e,goal=e.m,maxMoves=e.p.n*e.p.n,maxSearch=25000){
        const h0=e.bound(e.start.body[0],e.full,goal);
        if(h0>maxMoves)return {count:Infinity,expanded:0,exhausted:true};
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
        const start={...e.start,f:h0,seq:seq++};
        start.key=e.key(start.body[0],0,start.shape);best.set(start.key,0);push(start);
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
                best.set(t.key,g);push({...e.materialize(s,t,d),key:t.key,f:g+h,seq:seq++});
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
        const body=[path[1],path[0]],fruits=path.slice(2,2+params.fruitCount);
        const walls=shuffle(path.slice(2+params.fruitCount),rng(day^0x2a719cd3)).slice(0,params.wallCount);
        return {n,body,fruits,walls,layout:'Fallback'};
    }
    function generate(day,override=null){
        const cfg=dayConfig(day),params=override||cfg.params,target=cfg.target;
        const r=rng(Math.imul(day,0x85ebca6b)^0x128cced1);
        let chosen=null,bestRank=-Infinity,totalExpanded=0,attempts=0;
        for(let attempt=0;attempt<44&&totalExpanded<180000;attempt++){
            attempts++;
            const kind=randomInt(r,4),p=makeCandidate(params,r,kind);
            if(!p)continue;
            const e=prepare(p);
            if(!e)continue;
            const relaxed=e.bound(p.body[0],e.full);
            if(relaxed>p.n*p.n)continue;
            const g=[greedy(e,[0,1,2,3],false),greedy(e,[2,3,0,1],false),greedy(e,[1,0,3,2],true)];
            const feasible=g.filter(Number.isFinite),bestGreedy=feasible.length?Math.min(...feasible):Infinity;
            if(chosen&&target>0&&bestGreedy<=relaxed+1)continue;
            const optimal=solve(e,e.m,Math.min(p.n*p.n,bestGreedy),Math.min(18000,180000-totalExpanded));
            totalExpanded+=optimal.expanded;
            if(!Number.isFinite(optimal.count))continue;
            const difficulty=classify(optimal.count,relaxed,g);
            const rank=-100*Math.abs(difficulty.tier-target)+(target===0?-difficulty.score:Math.min(difficulty.score,25))+Math.min(optimal.count/10,8);
            if(rank>bestRank){chosen={p,optimal,difficulty};bestRank=rank;}
            if(difficulty.tier===target)break;
        }
        if(!chosen){
            const p=fallback(params,day),e=prepare(p),optimal=solve(e);
            chosen={p,optimal,difficulty:classify(optimal.count,optimal.count,[optimal.count,optimal.count,optimal.count])};
        }
        const {p,optimal,difficulty}=chosen;
        const point=i=>({x:i%p.n,y:Math.floor(i/p.n)});
        return {snakeStart:p.body.map(point),fruits:p.fruits.map(point),walls:p.walls.map(point),optimalMoves:{count:optimal.count,moves:optimal.moves},parameters:params,difficulty:{...difficulty,target,layout:p.layout,attempts,expanded:totalExpanded}};
    }
    function inverted(day,map){
        const n=map.parameters.mapSize,id=c=>c.y*n+c.x;
        const p={n,body:map.snakeStart.map(id),fruits:map.fruits.map(id),walls:map.walls.map(id)};
        const e=prepare(p),opt=map.optimalMoves.count;
        const r=rng(Math.imul(day,0x27d4eb2d)^0x6e4a1b55);
        const initial=opt-randomInt(r,Math.floor(opt/2)+1);
        const prefix=[0];let s=e.start;
        for(const d of map.optimalMoves.moves){
            const i=DIRS.indexOf(d),t=e.step(s,i);
            s=e.materialize(s,t,i);prefix.push(e.counts[s.mask]);
        }
        for(const limit of [...new Set([initial,Math.min(opt,initial+2),Math.min(opt,initial+5),opt])]){
            let upper=e.m;
            while(upper>prefix[limit]&&e.bound(p.body[0],e.full,upper)>limit)upper--;
            let capped=false;
            for(let k=upper;k>prefix[limit];k--){
                const result=solve(e,k,limit,18000);
                if(Number.isFinite(result.count))return {...map,moveLimit:limit,maxCollectableFruits:k};
                if(!result.exhausted){capped=true;break;}
            }
            if(!capped)return {...map,moveLimit:limit,maxCollectableFruits:prefix[limit]};
        }
        return {...map,moveLimit:opt,maxCollectableFruits:e.m};
    }
    function generateAsync(day,override=null,isInverted=false){
        if(typeof Worker==='undefined'||location.protocol==='file:'){
            return Promise.resolve().then(()=>{const map=generate(day,override);return isInverted?inverted(day,map):map;});
        }
        return new Promise((resolve,reject)=>{
            const worker=new Worker('assets/snakedle-engine.js');
            worker.onmessage=({data})=>{worker.terminate();if(data.error)reject(new Error(data.error));else resolve(data.map);};
            worker.onerror=event=>{worker.terminate();reject(new Error(event.message||'Snakedle worker failed'));};
            worker.postMessage({day,override,isInverted});
        });
    }
    return {FIRST_DAY,dayConfig,generate,generateAsync,inverted,prepare,solve};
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
