"""The three racers, at three levels of detail.

Armour is cut as separate plates from faceted shells, over a closed graphite core, so that
every panel gap, bevel and fastener is real geometry. Exhaust positions match vehicles.ts.
The Kestrel is in kestrel.py, the Mantis in mantis.py, the Stratos in stratos.py, and the pieces
the hulls share in parts.py.
"""

from kestrel import kestrel
from mantis import mantis
from stratos import stratos

LAMPS = ("Ion", "Hot", "Light")
SHIPS = {"Kestrel": kestrel, "Mantis": mantis, "Stratos": stratos}
