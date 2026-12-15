import {_decorator,Canvas,Component,Node,Sprite,SpriteAtlas,SpriteFrame,UITransform,Color,Vec3,EventTouch} from 'cc';
const {ccclass}=_decorator;
export interface RegionData {id:string;name:string;index:number;rect:number[]|null;anchor:number[];interaction:string;frames:{selection:string}|null;}
export interface MapData {reference:{width:number;height:number};regions:RegionData[];}
/** getUILocation是设计屏幕坐标，不能直接作为居中UI相机下的节点世界坐标。 */
export function mapTouchWorldPoint(node:Node,event:EventTouch):Vec3 {
  let parent:Node|null=node;
  while(parent){
    const camera=parent.getComponent(Canvas)?.cameraComponent;
    if(camera){const p=event.getLocation();return camera.screenToWorld(new Vec3(p.x,p.y,0));}
    parent=parent.parent;
  }
  throw Error('Daily map input requires a Canvas camera');
}
/** Attach to the map content node. Parent controls clipping, pan and uniform scale. */
@ccclass('ChinaMapView')
export class ChinaMapView extends Component {
  selectionAllowed:((id:string)=>boolean)|null=null;
  private data:MapData|null=null;private ids:Uint8Array|null=null;private atlas:SpriteAtlas|null=null;private root:Node|null=null;private selected:Node|null=null;private selectedId:string|null=null;private touchOrigin={x:0,y:0};
  initialize(data:MapData,ids:Uint8Array,atlas:SpriteAtlas,visual:SpriteFrame):void {
    if(ids.length!==data.reference.width*data.reference.height)throw Error('Invalid hit map');
    this.root?.destroy();this.root=null;this.selected=null;this.selectedId=null;this.data=data;this.ids=ids;this.atlas=atlas;
    const {width,height}=data.reference;const host=this.node.getComponent(UITransform)||this.node.addComponent(UITransform);host.setAnchorPoint(.5,.5);host.setContentSize(width,height);
    const root=new Node('MapContent');root.layer=this.node.layer;this.node.addChild(root);this.root=root;
    const base=new Node('MapVisual');base.layer=this.node.layer;const ui=base.addComponent(UITransform);ui.setContentSize(width,height);const s=base.addComponent(Sprite);s.sizeMode=Sprite.SizeMode.CUSTOM;s.spriteFrame=visual;s.trim=false;root.addChild(base);
    this.node.off(Node.EventType.TOUCH_START,this.onStart,this);this.node.off(Node.EventType.TOUCH_END,this.onEnd,this);
    this.node.on(Node.EventType.TOUCH_START,this.onStart,this);this.node.on(Node.EventType.TOUCH_END,this.onEnd,this);
  }
  selectRegion(id:string):void {
    if(this.selectionAllowed&&!this.selectionAllowed(id))return;
    if(!this.data||!this.root||!this.atlas)throw Error('Map not initialized');const r=this.data.regions.find(r=>r.id===id);if(!r)throw Error('Unknown regionId');
    let frame:SpriteFrame|null=null;if(r.frames){frame=this.atlas.getSpriteFrame(r.frames.selection)||this.atlas.getSpriteFrame(r.frames.selection+'.png');if(!frame)throw Error('Missing selection mask');}
    this.selected?.removeFromParent();this.selected?.destroy();this.selected=null;this.selectedId=id;
    if(r.rect&&frame){const [x,y,w,h]=r.rect,n=new Node('Selected_'+id);n.layer=this.node.layer;const ui=n.addComponent(UITransform);ui.setAnchorPoint(.5,.5);ui.setContentSize(w,h);const s=n.addComponent(Sprite);s.sizeMode=Sprite.SizeMode.CUSTOM;s.spriteFrame=frame;s.trim=false;s.color=Color.WHITE;n.setPosition(x+w/2-this.data.reference.width/2,this.data.reference.height/2-y-h/2);this.root.addChild(n);this.selected=n;}
    // Hong Kong / Macao deliberately emit selection without pretending a polygon exists.
    this.node.emit('region-selected',{regionId:r.id,regionName:r.name,anchor:r.anchor,interaction:r.interaction});
  }
  confirmChallenge():void {if(!this.data||!this.selectedId)throw Error('Select a region first');const r=this.data.regions.find(x=>x.id===this.selectedId)!;this.node.emit('challenge-requested',{regionId:r.id,regionName:r.name});}
  beginPointer(p:{x:number;y:number}):void {this.touchOrigin={x:p.x,y:p.y};}
  /** 接受相机换算后的世界坐标，再逆变换到地图源像素。 */
  pickPointer(p:{x:number;y:number}):void {this.pickAt(p.x,p.y);}
  private onStart(e:EventTouch):void {const p=e.getUILocation();this.touchOrigin={x:p.x,y:p.y};}
  private onEnd(e:EventTouch):void {const p=e.getUILocation();if(Math.hypot(p.x-this.touchOrigin.x,p.y-this.touchOrigin.y)>14)return;this.pickPointer(mapTouchWorldPoint(this.node,e));}
  private pickAt(uiX:number,uiY:number):void {
    if(!this.data||!this.ids)return;
    const local=this.node.getComponent(UITransform)!.convertToNodeSpaceAR(new Vec3(uiX,uiY,0)),{width,height}=this.data.reference;
    const x=Math.floor(local.x+width/2),y=Math.floor(height/2-local.y);
    if(x<0||y<0||x>=width||y>=height)return;
    const index=this.ids[y*width+x],region=this.data.regions.find(r=>r.index===index);
    if(region)this.selectRegion(region.id);
  }
  onDestroy():void {this.node.off(Node.EventType.TOUCH_START,this.onStart,this);this.node.off(Node.EventType.TOUCH_END,this.onEnd,this);this.data=null;this.ids=null;this.atlas=null;}
}
