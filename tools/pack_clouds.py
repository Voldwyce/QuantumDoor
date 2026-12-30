"""Empaqueta la salida de clouds.c: color premultiplicado arriba, alfa abajo."""
import numpy as np, sys
from PIL import Image
a = np.fromfile(sys.argv[1], np.uint8).reshape(1024, 3072, 4)
Image.fromarray(np.vstack([a[..., :3], np.repeat(a[..., 3:], 3, 2)])).save(sys.argv[2], quality=88, method=6)
