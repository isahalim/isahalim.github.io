"""Build the dune plate. Run with Blender 4.3's bpy, numpy and Python 3.11.
python tools/render_dunes.py /tmp/dunes.png 3200 18
cwebp -quiet -q 97 -m 6 -sharp_yuv /tmp/dunes.png -o assets/scene/plate.webp
python tools/dune_geometry.py
"""
import sys
from math import radians
from dune_geometry import terrain, ca, sa
import bpy
import numpy as np
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = int(sys.argv[3])
scene.cycles.max_bounces = 2
scene.cycles.use_denoising = True
scene.cycles.use_adaptive_sampling = True
scene.render.resolution_x = int(sys.argv[2])
scene.render.resolution_y = round(scene.render.resolution_x/1.6)
scene.render.resolution_percentage = 100
scene.render.film_transparent = True
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'
scene.render.filepath = sys.argv[1]
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.world = bpy.data.worlds.new('Starlight')
scene.world.use_nodes=True
scene.world.node_tree.nodes['Background'].inputs[0].default_value = (.131,.17,.26,1)
scene.world.node_tree.nodes['Background'].inputs[1].default_value = .79

def place(data,xyz,look):
    obj=bpy.data.objects.new(data.name,data)
    scene.collection.objects.link(obj)
    obj.location=xyz
    obj.rotation_euler=(Vector(look)-Vector(xyz)).to_track_quat('-Z','Y').to_euler()
    return obj

camera=bpy.data.cameras.new('Desert')
camera.type='ORTHO'
camera.ortho_scale=16
scene.camera=place(camera,(0,-43,5/ca+43*sa/ca),(0,0,5/ca))
sun=bpy.data.lights.new('Low light','SUN')
sun.angle=radians(15)
sun.color=(1,.697,.43)
sun.energy=4.4
place(sun,(-5.3,9.6,2.5),(0,0,0))
tree=bpy.data.lights.new('Crown','AREA')
tree.color=(.13,.56,1)
tree.energy=122
tree.shape='DISK'
tree.size=3
place(tree,(5.35,-1.,6.94),(5.15,-1.4,5.5))

# All crests cast real shadows across the terrain. Fine grains and tiny
# wind ridges share coordinates where one sand sheet overlaps another.
mat=bpy.data.materials.new('Dune sand')
mat.use_nodes=True
nodes=mat.node_tree.nodes
link=mat.node_tree.links.new
bsdf=nodes.get('Principled BSDF')
bsdf.inputs['Roughness'].default_value=.87
bsdf.inputs['Specular IOR Level'].default_value=.16
world=nodes.new('ShaderNodeNewGeometry').outputs['Position']
def noise(v,scale,detail,rough):
    node=nodes.new('ShaderNodeTexNoise')
    link(v,node.inputs['Vector'])
    node.inputs['Scale'].default_value=scale
    node.inputs['Detail'].default_value=detail
    node.inputs['Roughness'].default_value=rough
    return node.outputs['Fac']
def mix(a,b,fac):
    node=nodes.new('ShaderNodeMixRGB')
    link(fac,node.inputs[0])
    node.inputs[1].default_value=(*a,1)
    node.inputs[2].default_value=(*b,1)
    return node.outputs[0]

tone=noise(world,2.36,6,.64)
link(mix((.49,.30,.15),(.79,.54,.29),tone),bsdf.inputs['Base Color'])
vector=nodes.new('ShaderNodeVectorMath')
vector.operation='MULTIPLY'
link(world,vector.inputs[0])
vector.inputs[1].default_value=(1,6,1)
bumps=noise(vector.outputs[0],4.,4,.55)
def bump(height,dist,strength):
    node=nodes.new('ShaderNodeBump')
    node.inputs['Distance'].default_value=dist
    node.inputs['Strength'].default_value=strength
    link(height,node.inputs['Height'])
    return node
ripple=bump(bumps,.012,.22)
sand=bump(noise(world,126,1,.58),.0015,.33)
link(ripple.outputs[0],sand.inputs['Normal'])
link(sand.outputs[0],bsdf.inputs['Normal'])

def sheet(name,x,y,z):
    grid=np.stack((x,y,z),axis=-1).reshape(-1,3).astype(np.float32)
    idx=np.arange(x.size,dtype=np.int32).reshape(x.shape)
    quads=np.stack([idx[:-1,:-1],idx[:-1,1:],idx[1:,1:],idx[1:,:-1]],axis=-1).reshape(-1,4)
    mesh=bpy.data.meshes.new(name)
    mesh.vertices.add(len(grid))
    mesh.vertices.foreach_set('co',grid.ravel())
    mesh.loops.add(quads.size)
    mesh.loops.foreach_set('vertex_index',quads.ravel())
    mesh.polygons.add(len(quads))
    mesh.polygons.foreach_set('loop_start',np.arange(0,quads.size,4,dtype=np.int32))
    mesh.polygons.foreach_set('use_smooth',np.ones(len(quads),dtype=bool))
    mesh.update()
    mesh.materials.append(mat)
    obj=bpy.data.objects.new(name,mesh)
    scene.collection.objects.link(obj)

terrain(sheet)
bpy.ops.render.render(write_still=True)
