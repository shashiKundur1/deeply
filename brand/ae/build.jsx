// Deeply logo-breathe: real logo mark, alpha, warm glow rings.
app.beginUndoGroup("DeeplyBuild");
var proj = app.project;

// clean slate
while (proj.numItems > 0) { proj.item(1).remove(); }

var comp = proj.items.addComp("DeeplyMarkBreathe", 1080, 1080, 1, 4, 30);

// import the logo mark (transparent-ish PNG on ink; we'll use luma-free approach: place as is)
var io = new ImportOptions(File("/Users/shashi/Documents/projects/deeply/solace/app/assets/icon-only.png"));
var logo = proj.importFile(io);
var logoLayer = comp.layers.add(logo);
logoLayer.name = "mark";
logoLayer.property("Transform").property("Position").setValue([540, 540]);

// breathing scale on the mark
logoLayer.property("Transform").property("Scale").expression =
  "cyc = 4; p = (1 - Math.cos(2*Math.PI*(time % cyc)/cyc))/2; s = 62 + 8*p; [s, s]";

// soft glow behind: two rings as shape layers with alpha
function ring(name, size, color, delay, baseOp, opSwing, baseScale, scaleSwing, blur) {
  var L = comp.layers.addShape();
  L.name = name;
  var grp = L.property("Contents").addProperty("ADBE Vector Group");
  var el = grp.property("Contents").addProperty("ADBE Vector Shape - Ellipse");
  el.property("Size").setValue([size, size]);
  var fill = grp.property("Contents").addProperty("ADBE Vector Graphic - Fill");
  fill.property("Color").setValue(color);
  L.property("Transform").property("Position").setValue([540, 540]);
  L.property("Transform").property("Scale").expression =
    "cyc = 4; p = (1 - Math.cos(2*Math.PI*((time - " + delay + ") % cyc)/cyc))/2; s = " + baseScale + " + " + scaleSwing + "*p; [s, s]";
  L.property("Transform").property("Opacity").expression =
    "cyc = 4; p = (1 - Math.cos(2*Math.PI*((time - " + delay + ") % cyc)/cyc))/2; " + baseOp + " + " + opSwing + "*p";
  if (blur) {
    var fx = L.property("Effects").addProperty("ADBE Gaussian Blur 2");
    fx.property("Blurriness").setValue(blur);
  }
  return L;
}
ring("glow-mid", 760, [0.878, 0.545, 0.408, 1], 0.35, 22, 16, 84, 14, 40);
ring("glow-outer", 940, [0.933, 0.729, 0.639, 1], 0.7, 10, 10, 86, 12, 70);

// stack: mark on top
logoLayer.moveToBeginning();

proj.save(File("/Users/shashi/Documents/projects/deeply/solace/brand/ae/DeeplyMarkBreathe.aep"));

// render queue: PNG sequence with alpha
var rq = app.project.renderQueue;
while (rq.numItems > 0) { rq.item(1).remove(); }
var item = rq.items.add(comp);
item.outputModule(1).applyTemplate("PNG Sequence");
item.outputModule(1).file = File("/Users/shashi/Documents/projects/deeply/solace/brand/ae/seq/mark_[####].png");
"built:" + comp.name + " layers:" + comp.numLayers;
