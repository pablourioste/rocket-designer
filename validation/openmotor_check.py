"""Contraste con openMotor (GPL-3, no incluido). Uso: python3 openmotor_check.py RUTA_A_OPENMOTOR
Referencia de Rocket Designer para los mismos granos (n = 0,35; a = 3,87 mm/s): ver README."""
import sys; sys.path.insert(0,sys.argv[1])
import motorlib.motor as mm, numpy as np
from motorlib.propellant import Propellant
def run(kind,props,dt=.021,eps=8,seg=4):
    m=mm.Motor(); 
    m.propellant=Propellant({'name':'x','density':1750,'tabs':[{'minPressure':0,'maxPressure':6.8e7,'a':3.87e-3*1e6**-.35,'n':.35,'k':1.19,'t':3000*.95**2,'m':26}]})
    from motorlib.grains import grainTypes
    for _ in range(seg):
        g=grainTypes[kind](); g.setProperties(props); m.grains.append(g)
    m.nozzle.setProperties({'throat':dt,'exit':dt*eps**.5,'efficiency':.95,'divAngle':15,'convAngle':45,'throatLength':0,'slagCoeff':0,'erosionCoeff':0})
    m.config.setProperties({'maxPressure':6e7,'maxMassFlux':5000,'maxMachNumber':5,'minPortThroat':0,'flowSeparationWarnPercent':0,'burnoutWebThres':1e-5,'burnoutThrustThres':.1,'timestep':.01,'ambPressure':101325,'mapDim':1000,'sepPressureRatio':.4})
    r=m.runSimulation(); [print(a.description) for a in r.alerts][:3]
    return r.getMaxPressure()/1e5, r.getImpulse(), r.getBurnTime(), r.getPropellantMass()
b={'diameter':.098,'length':.16}
for k,p in [('BATES',{**b,'coreDiameter':.036,'inhibitedEnds':'Neither'}),('Finocyl',{**b,'coreDiameter':.036,'numFins':6,'finWidth':.006,'finLength':.015,'inhibitedEnds':'Both'}),('Moon Burner',{**b,'coreDiameter':.036,'coreOffset':.015,'inhibitedEnds':'Both'}),('C Grain',{**b,'slotWidth':.02,'slotOffset':0,'inhibitedEnds':'Both'})]:
    try: print(k,*['%.4g'%x for x in run(k,p)])
    except Exception as e: print(k,'ERR',repr(e)[:200])
