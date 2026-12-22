/*
 * atan reduction constants and polynomial from fdlibm s_atan.c / e_atan2.c
 * Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
 * Developed at SunPro, a Sun Microsystems, Inc. business.
 * Permission to use, copy, modify, and distribute this
 * software is freely granted, provided that this notice
 * is preserved.
 */
// Unsigned angle between non-degenerate segments. Keep the two sums
// separate and evaluate with ordinary binary64 operations in both engines.
export function bendAngle(y: number, x: number) {
  const z = Math.abs(y / x)
  let t = z,
    hi = 0,
    lo = 0
  if (z < 0.4375) {
    if (z < 2 ** -29) return x < 0 ? Math.PI - z : z
  } else if (z < 0.6875) {
    t = (2 * z - 1) / (2 + z)
    hi = 0.4636476090008061
    lo = 2.2698777452961687e-17
  } else if (z < 1.1875) {
    t = (z - 1) / (z + 1)
    hi = Math.PI / 4
    lo = 3.061616997868383e-17
  } else if (z < 2.4375) {
    t = (z - 1.5) / (1 + 1.5 * z)
    hi = 0.982793723247329
    lo = 1.3903311031230998e-17
  } else {
    t = -1 / z
    hi = Math.PI / 2
    lo = 6.123233995736766e-17
  }
  const u = t * t,
    w = u * u
  const odd =
    u *
    (3.33333333333329318027e-1 +
      w *
        (1.42857142725034663711e-1 +
          w *
            (9.09088713343650656196e-2 +
              w *
                (6.66107313738753120669e-2 +
                  w * (4.97687799461593236017e-2 + w * 1.62858201153657823623e-2)))))
  const even =
    w *
    (-1.99999999998764832476e-1 +
      w *
        (-1.1111110405462355788e-1 +
          w *
            (-7.69187620504482999495e-2 +
              w * (-5.83357013379057348645e-2 + w * -3.6531572744216915527e-2))))
  const a = hi - (t * (odd + even) - lo - t)
  return x < 0 ? Math.PI - (a - 1.2246467991473532e-16) : a
}
