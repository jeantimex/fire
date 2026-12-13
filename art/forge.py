"""Run with blender -b -t 6 -P art/forge.py after python art/textures.py."""
import bpy as b, bmesh, random
from math import sin, cos, pi, radians, atan2
from mathutils import Vector, Matrix
from pathlib import Path
from collections import defaultdict

b.ops.wm.read_factory_settings(use_empty=True)
art = Path(__file__).resolve().parent
scene = b.context.scene
scene.render.engine='CYCLES'
random.seed(321)
rnd=random.uniform
tau=pi*2
batches=defaultdict(list)
scale={}
part='Workshop'

def material(name, color, rough=.5, metal=0., maps=None, repeat=1., emission=None):
    m=b.data.materials.new(name)
    m.use_nodes=True
    bs=m.node_tree.nodes.get('Principled BSDF')
    bs.inputs['Base Color'].default_value=(*color,1)
    bs.inputs['Roughness'].default_value=rough
    bs.inputs['Metallic'].default_value=metal
    scale[m]=repeat
    if emission:
        bs.inputs['Emission Color'].default_value=(*emission,1)
        bs.inputs['Emission Strength'].default_value=1.
    if maps:
        for i,(channel,target) in enumerate([('Diffuse','Base Color'),('nor_gl','Normal'),('Rough','Roughness')]):
            node=m.node_tree.nodes.new('ShaderNodeTexImage')
            node.location=(-900,450-i*340)
            node.image=b.data.images.load(str(art/'maps'/f'{maps}_{channel}.jpg'),check_existing=True)
            out=node.outputs[0]
            if i: node.image.colorspace_settings.name='Non-Color'
            if i==1:
                n=m.node_tree.nodes.new('ShaderNodeNormalMap')
                n.location=(-510,30)
                m.node_tree.links.new(out,n.inputs['Color'])
                out=n.outputs[0]
            m.node_tree.links.new(out,bs.inputs[target])
    return m

rock=material('Basalt',(.14,)*3,maps='dark_rock',repeat=1.24)
wall=material('Castle',(.2,)*3,maps='castle_brick_01',repeat=3.2)
floor=material('Flagstone',(.2,)*3,maps='monastery_stone_floor',repeat=3.2)
oak=material('Oak',(.1,)*3,maps='rough_wood',repeat=0.96)
iron=material('Wrought',(.14,)*3,.53,.76,'rusty_metal_03',.85)
black=material('Scale',(.042,.034,.032),.62,.48)
coal=material('Charcoal',(.016,.012,.009),.94)
fire=material('Heart',(.13,.018,.002),emission=(1,.113,.004))
gold=material('Bronze',(.53,.245,.069),.33,.84)
light=material('Gilt',(.94,.56,.19),.24,.9)
steel=material('Damascene',(.58,.65,.76),.2,.95)
leather=material('Hide',(.11,.038,.018),.63,0,'brown_leather',.205)
blue=material('Glass',(.02,.056,.11),emission=(.14,.29,.56))
gem=material('Sapphire',(.02,.13,.24),.17,.38,emission=(.008,.15,.26))

def emit(bm,m,pos,rot=(0,0,0),bevel=0):
    if bevel:
        bmesh.ops.bevel(bm,geom=list(bm.edges),offset=bevel,segments=2,affect='EDGES',clamp_overlap=True)
    from mathutils import Euler
    bm.transform(Matrix.Translation(pos) @ Euler(rot).to_matrix().to_4x4())
    bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
    batches[part,m].append(bm)

def box(m,pos,d,bevel=.008,rot=(0,0,0)):
    bm=bmesh.new()
    bmesh.ops.create_cube(bm,size=1)
    bm.transform(Matrix.Diagonal((*d,1)))
    emit(bm,m,pos,rot,bevel)

def cyl(m,pos,r,h,n=32,rot=(0,0,0),bevel=0,r2=None):
    bm=bmesh.new()
    bmesh.ops.create_cone(bm,cap_ends=True,segments=n,radius1=r,radius2=r if r2 is None else r2,depth=h)
    emit(bm,m,pos,rot,bevel)

def lump(m,pos,d,rot=(0,0,0),rough=0):
    bm=bmesh.new()
    bmesh.ops.create_icosphere(bm,subdivisions=1,radius=1)
    for v in bm.verts: v.co*=rnd(1-rough,1+rough)
    bm.transform(Matrix.Diagonal((*d,1)))
    emit(bm,m,pos,rot)

def loft(m,loops,pos=(0,0,0),bevel=0,rot=(0,0,0)):
    bm=bmesh.new()
    rows=[[bm.verts.new(p) for p in loop] for loop in loops]
    bm.faces.new(rows[0])
    bm.faces.new(rows[-1])
    for u,v in zip(rows,rows[1:]):
        for i in range(len(u)): bm.faces.new([u[i-1],u[i],v[i],v[i-1]])
    emit(bm,m,pos,rot,bevel)

def hoop(m,x,y,z,r,h,th=.018,n=52):
    loft(m,[[(x+d*cos(a),y+d*sin(a),z+q) for d,q in [(r,-h/2),(r,h/2),(r-th,h/2),(r-th,-h/2)]] for a in [tau*i/n for i in range(n+1)]])

def ring(m,pos,r,t,rot=(0,0,0),stretch=1,n=24):
    loft(m,[[((r+t*cos(j*tau/7))*cos(i*tau/n),stretch*(r+t*cos(j*tau/7))*sin(i*tau/n),t*sin(j*tau/7)) for j in range(7)] for i in range(n+1)],pos,rot=rot)

# Flagstones, oak trusses and leaded arch windows
box(floor,(0,0,-.914),(12,10,.12))
# Separate wall sections for the orbit camera's cutaway view.
part='RearWall'
box(wall,(0,3.72,1.74),(12,.44,5.2))
for s in [-1,1]:
    part='LeftWall' if s<0 else 'RightWall'
    box(wall,(s*5.3,0,1.74),(.44,8,5.2))
part='RearWall'
for x in [-3.54,-1.04,1.15,3.65]:
    box(oak,(x,3.17,1.31),(.33,.39,4.4),.024)
    for z in [-.65,1.98,2.24,2.94]:
        box(iron,(x,3.17,z),(.356,.425,.092))
        for side in [-1,1]: lump(black,(x+.1*side,2.952,z),(.026,.023,.026))
    for s in [-1,1]: box(oak,(x+s*.45,3.14,2.53),(.18,.21,1.37),.01,(0,s*.8,0))
box(oak,(0,3.1,3.08),(10,.42,.31))
for x in [-2.29,2.4]:
    y=3.375
    z=1.49
    cyl(blue,(x,y,z),.675,.06,48,(pi/2,0,0))
    box(blue,(x,y,.86),(1.35,.065,1.26),0)
    for i in range(13):
        a=(i+.5)*pi/13
        box(rock,(x+.753*cos(a),y-.046,z+.753*sin(a)),(.188,.26,.177),.016,(0,-a,0))
    for i in range(-5,6):
        h=1.26+(.675**2-(i*.12)**2)**.5
        box(black,(x+i*.12,y-.06,.23+h/2),(.022,.05,h),0)
    for i in range(8):
        box(black,(x,y-.1,.38+i*.22),(1.36 if i<7 else 1.12,.05,.034),0)
    for s in [-1,1]:
        for i in range(5): box(rock,(x+s*.76,y-.06,.354+i*.25),(.18,.31,.25),.012)
    box(rock,(x,y-.135,.15),(1.89,.52,.16),.021)

part='Workshop'
# Anvil, stump and tool benches
x,y=-1.43,.56
cyl(oak,(x,y,-.55),.312,.616,16,bevel=.025,r2=.289)
for z in [-.73,-.323]: hoop(iron,x,y,z,.311,.048)
loft(iron,[[(x+a*w,y+b*d,z) for a,b in [(-1,-1),(1,-1),(1,1),(-1,1)]] for w,d,z in [(.29,.165,-.24),(.29,.165,-.19),(.14,.083,-.091),(.16,.102,.01),(.345,.123,.105),(.345,.123,.21)]],bevel=.012)
cyl(iron,(x-.516,y,.106),.012,.41,24,(0,pi/2,0),r2=.108)
box(iron,(x+.39,y,.157),(.188,.215,.103))
box(oak,(x+.01,y-.059,.269),(.63,.045,.053),.011,(0,-.076,-.42))
box(iron,(x+.22,y-.15,.29),(.109,.24,.133),.015,(0,0,-.42))
for x in [-2.44,2.6]:
    for j in range(4): box(oak,(x,1.76+j*.185,.042),(2.38,.18,.103))
    for i in [-1,1]:
        for j in [1.82,2.24]: box(oak,(x+i*.91,j,-.433),(.144,.14,.86))
    for stack in ([.59] if x>0 else [.23]):
        for i in range(random.randint(4,7)):
            cyl(iron,(x+stack+rnd(-.035,.035),1.85+i*.069,.117),.024,rnd(.35,.56),10,(0,pi/2,rnd(-.025,.025)))
for x,y,h in [(-1.12,1.3,.72),(2.08,1.25,.41),(-2.85,.64,-.29),(3.17,.5,-.15)]:
    for i in range(27): ring(iron,(x,y,h+i*.132),.049,.012,(pi/2,0,.4+i*pi/2),1.57,12)
    ring(iron,(x,y,h-.137),.098,.019,(pi/2,0,.35))


# Refractory blockwork, bolted hoops and a bed of cinders
part='Hearth'
for row in range(5):
    for i in range(15):
        a=(i+row*.5)*tau/15
        r=(.59,.534,.538,.543,.594)[row]+rnd(-.01,.01)
        loft(rock,[[(d*cos(t),d*sin(t),z) for d,t in [(.307,a-.2),(r,a-.205),(r,a+.205),(.307,a+.2)]] for z in [-.855+row*.19,-.664+row*.19+rnd(-.005,.005)]],bevel=.014)
cyl(black,(0,0,-.395),.438,.84)
for z in [-.589,-.169]:
    hoop(iron,0,0,z,.553,.086,.041)
    for i in range(22):
        a=i*tau/22
        lump(black,(.556*cos(a),.556*sin(a),z),(.022,)*3)
hoop(iron,0,0,.084,.337,.085,.034)
ring(iron,(0,0,.122),.323,.012,n=56)
cyl(fire,(0,0,.048),.306,.022)
for i in range(195):
    a=i*2.39996
    r=.284*(i/195)**.5
    lump(coal if random.random()>.13 else fire,(r*cos(a),r*sin(a),rnd(.063,.094)),(.047,.042,.031),(rnd(0,3),0,a),.31)
for i in range(330):
    a=rnd(0,tau)
    r=rnd(.58,1.97)
    d=.008+.05*random.random()**4
    lump(coal if i%4 else rock,(r*cos(a),r*sin(a),-.849),(d,d*.85,d*.55),(0,0,a),.32)
# Ceiling open to the overhead camera by toggling it in the viewer.
part='Ceiling'
for j in range(18):
    box(oak,(0,-4.25+j*.5,4.2),(10,.496,.12))
for j in range(6):
    box(oak,(0,-3.75+j*1.5,4.01),(10,.24,.28),.02)
part='Quench'
for j in range(-4,5):
    half=(.456**2-(j*.098)**2)**.5
    loft(oak,[[(1.42+x,sign*(.46**2-x*x)**.5,z) for x,sign in [(j*.098-.048,-1),(j*.098+.048,-1),(j*.098+.048,1),(j*.098-.048,1)]] for z in [-.829,-.775]],bevel=.001)
    for sign in [-1,1]:
        cyl(iron,(1.42+j*.098,sign*(half-.059),-.773),.009,.004,10)
for i in range(44):
    a=i*2.4
    r=rnd(.23,.424)
    lump(coal,(1.42+r*cos(a),r*sin(a),-.772),(.014,.019,.006),rough=.4)

for i in range(26):
    a=tau*i/26
    box(oak,(1.42+.465*cos(a),.465*sin(a),-.423),(.046,.112,.863+rnd(-.018,.016)),.005,(0,0,a))
for z in [-.767,-.472,-.096]:
    hoop(iron,1.42,0,z,.497,.059)
    for i in range(16):
        a=tau*i/16
        lump(black,(1.42+.499*cos(a),.499*sin(a),z),(.016,)*3)
for s in [-1,1]:
    ring(iron,(1.42+s*.516,0,-.276),.087,.013,(pi/2,0,pi/2))
    cyl(iron,(1.42+s*.498,0,-.19),.037,.09,12,(0,pi/2,0))

# Hero prop. The tip is the local origin for the simulation.
part='Blade'
section=[(-1,0),(-.69,.236),(-.29,.29),(-.19,.191),(0,.177),(.19,.191),(.29,.29),(.69,.236),(1,0)]
section+= [(x,-d) for x,d in reversed(section[1:-1])]
loft(steel,[[(x*r,-d*r,z) for x,d in section] for z,r in [(0,.0004),(.24,.074),(.98,.091),(1.087,.098),(1.124,.114),(1.235,.105),(1.31,.11)]],bevel=.0009)
part='Hilt'
for s in [-1,1]:
    outline=[(0,1.36),(.147,1.325),(.32,1.29),(.417,1.32),(.481,1.4),(.464,1.277),(.35,1.212),(.17,1.219),(0,1.165)]
    loft(gold,[[(s*x,y,z) for x,z in outline] for y in [-.044,.044]],bevel=.009)
    for f in [-1,1]:
        inset=[(.122,1.299),(.328,1.261),(.424,1.29),(.342,1.235),(.154,1.246)]
        loft(black,[[(s*x,f*y,z) for x,z in inset] for y in [.043,.046]],bevel=.001)
        for i in range(6):
            x=.16+.033*i
            lump(light,(s*x,f*.047,1.27-i*.004),(.009,.004,.008))
    for z,r in [(1.283,.14),(1.868,.086)]:
        cyl(gold,(0,s*.041,z),r,.068,8,(pi/2,0,0),.007)
        ring(light,(0,s*.078,z),r*.838,.007,(pi/2,0,0))
        cyl(black,(0,s*.078,z),r*.77,.009,28,(pi/2,0,0))
        for i in range(12):
            a=tau*i/12
            lump(light,(r*.659*cos(a),s*.087,z+r*.659*sin(a)),(.007,)*3)
        cyl(light,(0,s*.087,z),r*.548,.016,8,(pi/2,0,0),.002)
        cyl(gem,(0,s*.101,z),r*.473,.029,8,(s*-pi/2,0,0),r2=r*.26)
    for i in range(5):
        z=1.099-.047*i
        lump(light,(0,s*.018,z),(.009,.005,.019))
cyl(leather,(0,0,1.605),.051,.41,18,r2=.044)
for i in range(15):
    ring(black,(0,0,1.427+i*.024),.051-i*.00047,.0032,(0,.135,0))
for z in [1.406,1.783]:
    cyl(gold,(0,0,z),.065,.063,16,bevel=.004)
    for h in [-.023,.023]: ring(light,(0,0,z+h),.064,.004)
    for i in range(14): lump(black,(.065*cos(i*tau/14),.065*sin(i*tau/14),z),(.006,)*3)

# Grouped piles and work in progress. Keep the aisle between fire and bath open.
part='Workshop'
random.seed(853)
clay=material('Slipware',(.32,.092,.039),.31)
end=material('Split grain',(.35,.173,.076),.85)
brass=material('Patina',(.46,.23,.064),.41,.54)
pewter=material('Tin',(.32,.38,.39),.44,.5)
def crate(x,y,z,a,w=.68):
    def board(dx,dy,dz,d,rot=0,m=oak):
        box(m,(x+dx*cos(a)-dy*sin(a),y+dy*cos(a)+dx*sin(a),z+dz),d,.004,(0,rot,a))
    for s in [-1,1]:
        for i in range(4):
            board(0,s*.248,.06+i*.117,(w,.034,.112))
            board(s*(w/2-.02),0,.06+i*.117,(.028,.45,.112))
        for sign in [-1,1]:
            board(s*(w/2-.048),sign*.274,.235,(.074,.032,.47))
            for h in [.045,.424]: board(s*(w/2-.048),sign*.294,h,(.018,.012,.018),m=black)
        board(0,s*.272,.236,(((w-.167)**2+.427**2)**.5,.027,.063),-atan2(.427,w-.167))
    for i in range(4):board(0,-.18+.12*i,.463,(w-.06,.117,.028))

for x,y,a in [(-2.43,1.24,.18),(2.61,.55,-.24),(3.38,.84,.32),(.54,2.44,-.09),(-.24,2.5,.14),(-2.81,-.26,.23),(3.77,-.37,-.16)]:
    crate(x,y,-.854,a)
for x,y,a in [(2.61,.55,-.19),(.49,2.43,.09),(-2.43,1.24,-.04)]:crate(x,y,-.377,a,.61)

# The angle follows the long axis in plan. Split ends and cracks rotate with each billet.
def billet(x,y,z,r,L,a,pitch=0):
    axis=Vector((cos(a)*cos(pitch),sin(a)*cos(pitch),sin(pitch)))
    rot=(0,pi/2-pitch,a)
    cyl(oak,(x,y,z),r,L,8,rot)
    for side in [-1,1]:
        point=Vector((x,y,z))+axis*side*(L/2+.001)
        cyl(end,point,r*.92,.004,8,rot)
        point+=axis*side*.003
        box(black,point,(.071,.003,.002),0,rot)
for bx,by,count in [(.66,1.19,5),(-2.34,.33,4),(2.63,2.,5)]:
    for j in range(count-1):
        for i in range(count-j):
            if j==count-2 and i==0:continue
            x=bx+(i-(count-1-j)/2)*.169
            billet(x,by+rnd(-.14,.14),-.77+j*.145,rnd(.074,.086),rnd(.5,.84),-pi/2+rnd(-.078,.078))
    billet(bx+.08,by-.056,-.77+(count-2)*.145+.109,.076,.55,rnd(-1.03,-.62),-.105)
for x,y,r,L,a in [(-1.99,-.38,.086,.72,-.73),(-1.85,-.71,.074,.54,-.22),
                  (-.95,.04,.062,.45,.44),(.37,1.81,.09,.79,.21),
                  (1.4,1.14,.081,.45,.9),(2.97,-.34,.073,.63,1.97),
                  (2.55,-.88,.085,.75,.14),(.08,-1.55,.072,.57,-.59),
                  (.74,-1.31,.088,.79,.26),(-.58,-1.07,.074,.54,1.99)]:
    billet(x,y,-.854+r,r,L,a)
billet(.39,-1.36,-.651,.072,.72,.42,.21)
billet(-1.97,-.58,-.644,.069,.61,.81,.087)

# Riveted coal scuttles and discarded fuel.
for x,y,r in [(-.81,.53,.233),(2.25,-.27,.259),(-2.7,-1.16,.32)]:
    h=r*1.55
    cyl(iron,(x,y,-.854+h/2),r*.68,h,16,r2=r)
    for p in [.12,.85,1]:hoop(black,x,y,-.854+p*h,r*(.71+.32*p),.024,n=20)
    for i in range(51):
        a=i*2.39996
        d=r*.91*(i/51)**.5
        lump(coal,(x+d*cos(a),y+d*sin(a),-.854+h+.106*(1-d/r)+rnd(-.02,.017)),(.062,.054,.048),(0,rnd(0,2),a),.38)
    for i in range(28):
        a=rnd(0,tau)
        d=rnd(.8,1.95)*r
        lump(coal,(x+d*cos(a),y+d*sin(a),-.842),(.034,.021,.025),(0,.3,a),.44)

part='RearWall'
# Rack of long-handled hammers and horseshoes.
box(oak,(.041,3.12,1.59),(1.78,.215,.132))
for j in range(7):
    x=-.696+j*.244
    cyl(iron,(x,2.925,1.59),.018,.195,8,(pi/2,0,0))
    if j in [0,3,4,6]:
        l=rnd(.52,.92)
        cyl(oak,(x,2.89,1.60-l/2),.023,l,10)
        box(iron,(x,2.89,1.637),(.192,.093,.094),.009)
        cyl(black,(x,2.89,1.62-l),.028,.137,10)
    else:
        for k in range(2):
            loft(iron,[[(x+r*cos(a),2.88-k*.026+dy,1.476+r*sin(a)) for r,dy in [(.085,-.011),(.119,-.011),(.119,.011),(.085,.011)]] for a in [-.54+i*.211 for i in range(21)]])

# Round the profile before revolving it so the shoulder and lip catch light
# continuously without losing the raised rim or recessed mouth.
def vessel(m,profile,pos,rot=(0,0,0)):
    for _ in range(2):
        profile=[profile[0]]+[(t*(1-f)+u*f,r*(1-f)+s*f)
            for (t,r),(u,s) in zip(profile,profile[1:]) for f in (.25,.75)]+[profile[-1]]
    loft(m,[[(r*cos(i*tau/48),r*sin(i*tau/48),t) for i in range(48)]
            for t,r in profile],pos,rot=rot)

part='Bottles'
# Shelves, jars, and stacked metal blanks.
def pot(x,y,z,h,m):
    profile=[(0,.29),(.08,.31),(.24,.41),(.54,.425),(.72,.35),(.85,.17),(.94,.17),(.96,.207),(1,.207)]
    vessel(m,[(h*t,h*r) for t,r in profile],(x,y,z))
    cyl(black,(x,y,z+h),h*.147,.003,36)
    for t,r in [(.51,.43),(.58,.415),(.965,.211)]:
        hoop(brass,x,y,z+h*t,h*r,.009,.005,48)
for x,y,h,m in [(-3.33,1.834,.41,clay),(-1.61,2.22,.32,pewter),(1.612,1.88,.46,clay),(1.91,2.22,.29,clay),(3.49,2.21,.34,pewter)]:
    pot(x,y,.095,h,m)
pot(2.62,.54,.101,.38,clay)
pot(2.15,.64,-.854,.49,iron)
pot(-1.08,1.768,-.854,.58,clay)
part='Workshop'
for x in [-2.85,2.51]:
    for k in range(6):
        box(pewter,(x+rnd(-.04,.04),1.99,.124+k*.056),(.33,.164,.054),.009,(0,0,rnd(-.21,.21)))
    for j in range(6):
        ring(iron,(x+.34,1.91,.108+.025*j),.093,.012,n=16)

# Cart wheel braced against the back wall.
x,y,z=-.47,1.94,-.252
for r,m in [(.553,oak),(.595,iron)]:ring(m,(x,y,z),r,.049 if m==oak else .014,(pi/2,0,0),n=42)
for i in range(6):box(oak,(x,y,z),(.035,.054,1.087),.003,(0,pi*i/6,0))
cyl(iron,(x,y,z),.103,.21,16,(pi/2,0,0))
cyl(black,(x,y-.11,z),.055,.045,12,(pi/2,0,0))

# Broken boards, filings, scraps, washers and short lengths of bar.
for x,y in [(-1.27,-.05),(2.53,-.62),(-.47,1.18),(.16,1.53),(1.12,.78),(-2.2,-1.13)]:
    for i in range(23):
        a=rnd(0,tau)
        px=x+rnd(-.31,.31)
        py=y+rnd(-.28,.28)
        if px*px+py*py<.4 or (px-1.42)**2+py**2<.274:continue
        if i%6==0:ring(iron,(px,py,-.843),rnd(.018,.048),.007,n=9)
        else:box(random.choice([iron,end,oak,black]),(px,py,-.843),(rnd(.029,.245),rnd(.009,.044),rnd(.008,.021)),0,(0,.018,a))

part='Bottles'
# Stoneware and glazed bottles on their sides. Wide shoulders rest on the flags.
green=material('Bottle green',(.034,.133,.088),.18,.18)
amber=material('Amber',(.23,.063,.012),.21,.16)
def fallen(x,y,L,a,m):
    r=L*.209
    profile=[(0,.85),(.027,1),(.475,1),(.58,.96),(.65,.75),(.702,.43),(.75,.315),(.922,.315),(.937,.408),(.984,.41),(1,.36),(1,.235),(.866,.235)]
    rot=(0,pi/2,a)
    center=Vector((x,y,-.852+r))
    axis=Vector((cos(a),sin(a),0))
    vessel(m,[((t-.35)*L,r*w) for t,w in profile],center,rot)
    cyl(black,center+axis*(.524*L),r*.228,.002,20,rot)
    for t in [.081,.116,.421]:
        ring(m,center+axis*((t-.35)*L),r,.0027,rot,n=48)
for params in [(-1.26,-.21,.394,.17,green),(-.99,-.515,.28,2.62,amber),
               (.71,-.28,.356,-1.26,amber),(2.083,-.671,.385,3.32,green),
               (1.87,1.41,.344,.34,clay),(-1.56,1.33,.294,-2.9,green),
               (2.94,.074,.32,-.21,amber),(-.2,-1.154,.322,-.56,green)]:
    fallen(*params)

part='Workshop'
# Torn and curled paper. Irregular edges, folded corners and broken ink lines.
paper=material('Flax',(.49,.384,.23),.89)
dampPaper=material('Water stained',(.198,.137,.077),.52)
ink=material('Ink',(.044,.032,.018),.98)
def scrap(x,y,z,w,h,a,wet=False,draw=False):
    bm=bmesh.new()
    cols,rows=(9,12) if draw else (4,5)
    curl=rnd(.047,.165)*min(w,h)*(.34 if wet else 1)
    phase=rnd(0,tau)
    def sheet(u,v):
        fold=max(0,u+v-.56)**2
        height=curl*(.31+.22*sin(7*u+phase)*cos(v*5)+.6*v*v+3.8*fold+u*u+.62*abs(u-v*.37))
        return (u*w,v*h,height)
    grid=[]
    for j in range(rows+1):
        row=[]
        for i in range(cols+1):
            u,v=i/cols-.5,j/rows-.5
            if i in (0,cols):u+=rnd(-.058,.058)
            if j in (0,rows):v+=rnd(-.039,.039)
            row.append(bm.verts.new(sheet(u,v)))
        grid.append(row)
    for j in range(rows):
        for i in range(cols):
            if (i==0 or i==cols-1) and random.random()<.09:continue
            row=grid[j]
            bm.faces.new([row[i],row[i+1],grid[j+1][i+1],grid[j+1][i]])
    emit(bm,dampPaper if wet else paper,(x,y,z),(0,0,a))
    if draw:
        for j in range(9):
            v=-.36+.073*j
            for k in range(random.randint(1,3)):
                u=-.39+k*.232
                px,py,pz=sheet(u+.09,v)
                box(ink,(x+px*cos(a)-py*sin(a),y+px*sin(a)+py*cos(a),z+pz+.0016),
                    (w*rnd(.092,.203),.002,.0006),0,(0,0,a))
random.seed(456)
for x,y,a,wet in [(-1.47,-.459,.29,False),(-.823,-.64,-.62,True),(.234,-.784,.24,True),
                   (.919,-.609,-.31,False),(2.168,.344,1.61,False),(-1.99,.73,.44,True),
                   (.106,1.138,1.074,False),(1.823,-.944,2.7,True)]:
    scrap(x,y,-.845,.222,.278,a,wet,True)
    for j in range(6):
        ang=rnd(0,tau)
        length=rnd(.14,.413)
        px=x+length*cos(ang)
        py=y+length*sin(ang)
        if px**2+py**2>.36 and (px-1.42)**2+py**2>.265:
            scrap(px,py,-.844+j*.0004,rnd(.035,.105),rnd(.05,.146),rnd(0,tau),random.random()<.54)
for x,y,a in [(-1.54,1.82,-.15),(2.087,1.794,.3),(3.218,1.733,-.73)]:
    scrap(x,y,.096,.235,.32,a,False,True)
    scrap(x+.09,y+.051,.104,.186,.245,a-.56,False,True)
# Consolidate by material for WebGL. Use world-scale, dominant-axis UVs.
for (label,m),pieces in batches.items():
    vertices=[]
    faces=[]
    for bm in pieces:
        start=len(vertices)
        bm.verts.index_update()
        vertices.extend(tuple(v.co) for v in bm.verts)
        faces.extend([start+v.index for v in f.verts] for f in bm.faces)
        bm.free()
    data=b.data.meshes.new(label+'_'+m.name)
    data.from_pydata(vertices,[],faces)
    data.update()
    data.materials.append(m)
    if label=='Bottles' and m not in (black,brass):
        for face in data.polygons:
            face.use_smooth=len(face.vertices)==4
    if scale[m]!=1.:
        uv=data.uv_layers.new()
        for poly in data.polygons:
            axis=max(range(3),key=lambda j:abs(poly.normal[j]))
            u,v=[(1,2),(0,2),(0,1)][axis]
            for i in poly.loop_indices:
                p=data.vertices[data.loops[i].vertex_index].co
                uv.data[i].uv=(p[u]/scale[m],p[v]/scale[m])
    obj=b.data.objects.new(data.name,data)
    scene.collection.objects.link(obj)
    if label in ('Blade','Hilt'): obj.location.z=.17

b.ops.object.camera_add(location=(1.04,-4.95,1.52))
cam=b.context.object
cam.rotation_euler=(Vector((.59,0,.79))-cam.location).to_track_quat('-Z','Y').to_euler()
scene.camera=cam
cam.data.lens=34
scene.render.resolution_x=1200
scene.render.resolution_y=900
for pos,c,w,r in [((0,0,.49),(1,.36,.086),85,.26),((1,2,2.65),(.31,.58,1),145,1.1),((-2,-2,3),(.64,.74,1),110,1.6)]:
    b.ops.object.light_add(type='POINT',location=pos)
    lamp=b.context.object.data
    lamp.color=c
    lamp.energy=w
    lamp.shadow_soft_size=r
scene.cycles.samples=16
b.ops.file.pack_all()
b.context.preferences.filepaths.save_version=0
b.ops.wm.save_as_mainfile(filepath=str(art/'Forge.blend'),compress=True)
b.ops.export_scene.gltf(filepath=str(art.parent/'public/forge.glb'),export_format='GLB',export_image_format='AUTO',export_cameras=False,export_lights=False)
