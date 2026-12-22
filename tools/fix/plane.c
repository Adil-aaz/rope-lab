// Fixed workspace. One call per entire horizontal projection, up to N=384.
static double buf[14*385 + 6];
void _start(void) {}
unsigned ptr(void) { return (unsigned)buf; }

int project(int n, double rad, double h2, double ms, double mk, int final) {
  if (n < 1 || n > 385) return -2;
  double *x=buf, *old=x+3*n, *w=old+3*n, *b=w+n, *t=b+3*n, *depth=t+3*n, *s=depth+n;
  for (int i=0; i<n; ++i) {
    int j=3*i;
    double W=w[i], a=x[j+1];
    if (b[j+1]) a-=W*b[j+1];
    depth[i]=a;
    double l=0;
    if (a<rad-1e-14) {
      if (!W) return -1;
      l=(rad-a)/W;
      a+=W*l;
      if (final) s[0]+=l/h2;
    }
    x[j+1]=a;
    b[j+1]=l;
    if (!ms) continue;
    double L=__builtin_sqrt(l*l);
    if (!L || !W) {
      if (t[j] || t[j+1] || t[j+2]) {
        for (int k=j;k<j+3;k++) {
          x[k]-=W*t[k];
          t[k]=0;
        }
      }
      continue;
    }
    double X=x[j]-old[j]-W*t[j], Y=a-old[j+1]-W*t[j+1], Z=x[j+2]-old[j+2]-W*t[j+2];
    double d=(X*0+Y*l+Z*0)/(L*L), u=X-d*0, v=Y-d*l, z=Z-d*0;
    double slip=__builtin_sqrt(u*u+v*v+z*z), required=slip/W;
    int stick=required<=ms*L;
    double impulse=stick?required:mk*L, scale=slip>0?-impulse/slip:0;
    t[j]=scale*u; t[j+1]=scale*v; t[j+2]=scale*z;
    x[j]=old[j]+X+W*t[j];
    x[j+1]=old[j+1]+Y+W*t[j+1];
    x[j+2]=old[j+2]+Z+W*t[j+2];
    if (final) {
      double work=(t[j]*(x[j]-old[j])+t[j+1]*(x[j+1]-old[j+1])+t[j+2]*(x[j+2]-old[j+2]))/h2;
      if (work>s[1]) s[1]=work;
      if (!stick) s[2]-=work;
      s[3]+=impulse/h2;
      s[stick?4:5]++;
    }
  }
  return 0;
}
