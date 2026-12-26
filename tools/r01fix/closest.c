// Strict FP. Compare all boundary features before the interior, in R01 order.
// Register arguments avoid copying the whole rope for one sequential pair.
#ifdef __wasm_simd128__
typedef double XY __attribute__((vector_size(16)));
#endif
static double result[6];
void _start(void) {}
unsigned ptr(void) { return (unsigned)result; }
static double clip(double x){return x<=0?0:x>1?1:x;}
static inline double dist(double X,double Y,double Z,double u,double v,double w,
                           double p,double q,double r,double s,double t) {
#ifdef __wasm_simd128__
  XY d=(XY){X,Y}+(XY){u,v}*s-(XY){p,q}*t;
  XY sq=d*d;
  double z=Z+s*w-t*r;
  return sq[0]+sq[1]+z*z;
#else
  double x=X+s*u-t*p,y=Y+s*v-t*q,z=Z+s*w-t*r;
  return x*x+y*y+z*z;
#endif
}
void measure(double a,double b,double c,double d,double e,double f,
             double g,double h,double i,double j,double k,double o) {
  double X=a-g,Y=b-h,Z=c-i,u=d-a,v=e-b,w=f-c,p=j-g,q=k-h,r=o-i;
  double A=u*u+v*v+w*w,B=u*p+v*q+w*r,C=p*p+q*q+r*r;
  double D=X*u+Y*v+Z*w,E=X*p+Y*q+Z*r;
  double l=v*r-w*q,m=w*p-u*r,n=u*q-v*p,det=l*l+m*m+n*n;
  double bs=0,bt=C?clip((E+0*B)/C):0;
  double best=dist(X,Y,Z,u,v,w,p,q,r,bs,bt);
  for(int z=0;z<4;z++){
    double s,t;
    if(z==0){s=1;t=C?clip((E+B)/C):0;}
    else if(z<3){t=z-1;s=A?clip((t*B-D)/A):0;}
    else{
      if(!(det>1e-28*A*C))break;
      s=((q*Z-r*Y)*l+(r*X-p*Z)*m+(p*Y-q*X)*n)/det;
      t=((v*Z-w*Y)*l+(w*X-u*Z)*m+(u*Y-v*X)*n)/det;
      if(!(s>=0&&s<=1&&t>=0&&t<=1))break;
    }
    double val=dist(X,Y,Z,u,v,w,p,q,r,s,t);
    if(val<best){best=val;bs=s;bt=t;}
  }
  double x=X+bs*u-bt*p,y=Y+bs*v-bt*q,z=Z+bs*w-bt*r;
  double len=__builtin_sqrt(best);
  if(len>1e-13){x/=len;y/=len;z/=len;}
  else if(det>1e-24*A*C){
    double scale=__builtin_sqrt(det);
    x=l/scale;y=m/scale;z=n/scale;
  }else{
    int useX=__builtin_fabs(u)>__builtin_fabs(v);
    double H=useX?__builtin_sqrt(u*u+w*w):__builtin_sqrt(v*v+w*w);
    x=H?(useX?-w/H:0):1;
    y=H?(useX?0:-w/H):0;
    z=H?(useX?u/H:v/H):0;
  }
  result[0]=bs; result[1]=bt; result[2]=x; result[3]=y; result[4]=z; result[5]=len;
}
