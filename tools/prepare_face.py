"""Build the visor portrait locally from a straight-on and a relaxed expression.

Run from the repo root using mediapipe, numpy, scipy and opencv:
python3 tools/prepare_face.py face_landmarker.task IMG_0376.jpeg IMG_0352.jpeg
Model: https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task
"""
from pathlib import Path
import struct
import sys

import cv2
import mediapipe as mp
import numpy as np
from scipy.interpolate import PchipInterpolator, RBFInterpolator


def extract(detector, path):
    image = cv2.imread(path)
    frame = mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(image, cv2.COLOR_BGR2RGB))
    result = detector.detect(frame)
    if not result.face_landmarks:
        raise ValueError(f"No face found in {path}")
    h, w = image.shape[:2]
    points = np.array([(p.x*w, p.y*h, p.z*w) for p in result.face_landmarks[0][:468]])
    # Center on the lids and undo the foreshortening in a near-field selfie
    # before bringing both sets of landmarks into the same head frame.
    local = (points - points[[159, 145, 386, 374]].mean(axis=0)) * [1, -1, -1]
    local[:, :2] *= 1 - local[:, 2:] / (4.5 * np.ptp(local[:, 0]))
    xyz = local @ result.facial_transformation_matrixes[0][:3, :3]
    xyz /= np.ptp(xyz[:, 0])
    xyz[:, 2] *= .85
    return xyz, points[:, :2], image


vision = mp.tasks.vision
options = vision.FaceLandmarkerOptions(
    base_options=mp.tasks.BaseOptions(model_asset_path=sys.argv[1]),
    output_facial_transformation_matrixes=True,
)
with vision.FaceLandmarker.create_from_options(options) as detector:
    front, pixels, photo = extract(detector, sys.argv[2])
    relaxed, _, _ = extract(detector, sys.argv[3])

# Soften the smile while retaining the eye line of the straight-on portrait.
blend = np.clip((.05 - front[:, 1:2]) * 1.8, .08, .53)
face = front * (1 - blend) + relaxed * blend
width, height = 104, 132
ys = np.linspace(face[152, 1] + .001, .485, height)


def outline(side, indices):
    # Extend the temples to the hairline, just under the hood.
    x, y = face[indices, :2].T
    return PchipInterpolator(np.r_[y, .42, .485], np.r_[x, side*.325, side*.20])(ys)


left = outline(-1, [152,148,176,149,150,136,172,58,132,93,234,127,162,21,54])
right = outline(1, [152,377,400,378,379,365,397,288,361,323,454,356,389,251,284])
xs = np.linspace(left, right, width, axis=1)
grid = np.column_stack((xs.ravel(), np.repeat(ys, width)))

# A thin-plate spline samples the curved surface and its photographic
# coordinates together. Allow more smoothing where the cheek turns away
# from the camera and the projected landmarks crowd together.
smoothing = .00048 + .005 * np.clip((np.abs(face[:, 0])-.29)*7, 0, 1)**2
surface = RBFInterpolator(face[:, :2], np.column_stack((face[:, 2], pixels)), smoothing=smoothing)
depth, u, v = surface(grid).T
depth -= .055 * np.maximum(0, (grid[:, 1] - .34) / .145)**2

# Sample just inside the outline to exclude background pixels. Use four
# luminance samples per vertex to reduce sparkle on the moving portrait.
gray = cv2.cvtColor(photo, cv2.COLOR_BGR2GRAY)
step = np.ptp(pixels[:, 0]) / width
u = u.astype('f').reshape(xs.shape)
v = v.astype('f').reshape(xs.shape)
u -= 2.15 * step * np.linspace(-1, 1, width)**7
tone = np.zeros(xs.shape)
for dx in (-.22, .22):
    for dy in (-.22, .22):
        tone += .25 * cv2.remap(gray, u + float(dx*step), v + float(dy*step), cv2.INTER_LINEAR)

# Only row extents, depth and a single light value per vertex ship to the site.
samples = np.empty(xs.shape, dtype=[('z', '<i2'), ('tone', 'u1')])
samples['z'] = np.rint(depth.reshape(xs.shape) * 32767)
samples['tone'] = tone
with Path('assets/sculpture/navigator-face.mesh').open('wb') as out:
    out.write(struct.pack('<HHff', width, height, ys[0], ys[-1]))
    out.write(np.column_stack((left, right)).astype('<f4').tobytes())
    out.write(samples.tobytes())
