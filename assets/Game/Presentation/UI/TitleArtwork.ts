import { isValid, JsonAsset, Node, Sprite, SpriteAtlas, UITransform } from 'cc';
import { ResManager } from '../../../Framework/Core/ResManager';
import { LifecycleScope } from '../../../Framework/Kernel/LifecycleScope';
import { ARENA_TITLE_STAGES } from '../../Config/ArenaTitles';

export interface TitleManifest {
    readonly version:number;
    readonly atlas:string;
    readonly regions:readonly {id:string;name:string;textFrame:string;decorFrame:string}[];
    readonly daily:readonly {level:number;name:string;background:string;text:string}[];
    readonly arena:readonly {level:number;name:string;background:string;text:string}[];
    readonly layouts:Readonly<Record<'daily'|'arena',{size:number[];layers:{slot:string;frame?:string;rect:number[]}[]}>>;
    readonly frames:Readonly<Record<string,{x:number;y:number;width:number;height:number}>>;
}
export type TitleRequest={readonly kind:'arena';readonly titleLevel:number}|{readonly kind:'daily';readonly regionId:string;readonly titleLevel:number};
export interface TitleArtworkAssets { readonly atlas:SpriteAtlas;readonly data:TitleManifest; }

/** 只导入运行三文件；所有异步资源由页面scope持有，不加载预览/源稿或自动发放每日称号。 */
export async function loadTitleArtwork(scope:LifecycleScope):Promise<TitleArtworkAssets>{
    // 称号图集只在展示页共享，最后一个页面关闭后释放纹理，不放入空闲缓存。
    const options={bundle:'game-arena',scope,timeoutMs:30000,evictWhenUnused:true};
    const [atlas,json]=await Promise.all([
        ResManager.Instance.acquire('TitleUI/titles_ui',SpriteAtlas,options),
        ResManager.Instance.acquire('TitleUI/titles_ui',JsonAsset,options),
    ]);
    if(!scope.isActive)throw Error('Title artwork owner closed');
    const data=json.value.json as TitleManifest;
    if(!data||data.version!==1||data.atlas!=='titles_ui'||!Array.isArray(data.regions)||data.regions.length!==34||
        !Array.isArray(data.arena)||data.arena.length!==8||!Array.isArray(data.daily)||data.daily.length!==10||
        !data.frames||Object.keys(data.frames).length!==74||!data.layouts)throw Error('Invalid title artwork manifest');
    if(new Set(data.regions.map(r=>r.id)).size!==34)throw Error('Duplicate title artwork region');
    for(const [id,r]of Object.entries(data.frames)){
        const frame=atlas.value.getSpriteFrame(id)??atlas.value.getSpriteFrame(id+'.png');
        if(!r||!frame||frame.rotated||frame.rect.width!==r.width||frame.rect.height!==r.height||frame.rect.x!==r.x||frame.rect.y!==r.y||
            frame.originalSize.width!==r.width||frame.originalSize.height!==r.height||frame.offset.x!==0||frame.offset.y!==0)
            throw Error('Title artwork frame must retain delivered canvas: '+id);
        frame.packable=false;
    }
    for(let i=0;i<ARENA_TITLE_STAGES.length;i++)if(data.arena.find(t=>t.level===i+1)?.name!==ARENA_TITLE_STAGES[i].name)throw Error('Arena title artwork/name mismatch');
    return {atlas:atlas.value,data};
}

/** 组合器按交付的完整画布摆放，不裁紧书法字图，也不叠加备用白麻将/云景。 */
export function createTitleArtwork(host:Node,assets:TitleArtworkAssets,request:TitleRequest):Node {
    if(!host.isValid||request.kind!=='arena'&&request.kind!=='daily')throw Error('Invalid title artwork host/kind');
    const {data,atlas}=assets,max=request.kind==='arena'?8:10;
    if(!Number.isInteger(request.titleLevel)||request.titleLevel<1||request.titleLevel>max)throw Error('Invalid title artwork level');
    const title=data[request.kind].find(t=>t.level===request.titleLevel);
    const region=request.kind==='daily'?data.regions.find(r=>r.id===request.regionId):undefined;
    if(!title||request.kind==='daily'&&!region)throw Error('Unknown title artwork region/level');
    const slots:Readonly<Record<string,string|undefined>>={background:title.background,titleText:title.text,regionText:region?.textFrame};
    const layout=data.layouts[request.kind];
    const [w,h]=layout.size;
    const parts=layout.layers.map(part=>{
        const id=part.frame??slots[part.slot],frame=id?(atlas.getSpriteFrame(id)??atlas.getSpriteFrame(id+'.png')):null;
        if(!id||!frame||!data.frames[id]||part.rect.length!==4||part.rect.some(v=>!Number.isFinite(v)))throw Error('Invalid title artwork layer');
        return {part,frame};
    });
    const root=new Node('TitleUI_'+request.kind);root.layer=host.layer;
    root.addComponent(UITransform).setContentSize(w,h);
    try{
        for(const {part,frame}of parts){
            const node=new Node(part.slot);node.layer=host.layer;root.addChild(node);
            const [x,y,width,height]=part.rect,transform=node.addComponent(UITransform);transform.setAnchorPoint(.5,.5);transform.setContentSize(width,height);
            const sprite=node.addComponent(Sprite);sprite.type=Sprite.Type.SIMPLE;sprite.sizeMode=Sprite.SizeMode.CUSTOM;sprite.trim=false;sprite.spriteFrame=frame;
            node.setPosition(x+width/2-w/2,h/2-y-height/2,0);
        }
        host.addChild(root);return root;
    }catch(error){root.destroy();throw error;}
}

/** 每个展示槽最多保留一个组合；切换先完整建新节点再替换，失败保留上一帧。 */
export class TitleArtworkView {
    private node?:Node;
    private key='';
    private closed=false;
    constructor(private readonly host:Node,private readonly assets:TitleArtworkAssets){}
    show(request:TitleRequest,width:number):void {
        if(this.closed||!isValid(this.host,true))throw Error('Title artwork view closed');
        if(!Number.isFinite(width)||width<=0)throw Error('Invalid title artwork width');
        const key=JSON.stringify([request,width]);if(this.key===key)return;
        const next=createTitleArtwork(this.host,this.assets,request),native=this.assets.data.layouts[request.kind].size[0];
        next.setScale(width/native,width/native,1);const previous=this.node;this.node=next;this.key=key;
        if(previous&&isValid(previous,true)){previous.removeFromParent();previous.destroy();}
    }
    dispose():void {
        this.closed=true;
        if(this.node&&isValid(this.node,true)){
            for(const sprite of this.node.getComponentsInChildren(Sprite))sprite.spriteFrame=null;
            this.node.removeFromParent();
            this.node.destroy();
        }
        this.node=undefined;this.key='';
    }
}
