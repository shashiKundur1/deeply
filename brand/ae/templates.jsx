var rq = app.project.renderQueue;
while (rq.numItems > 0) { rq.item(1).remove(); }
var comp = null;
for (var i = 1; i <= app.project.numItems; i++) if (app.project.item(i) instanceof CompItem) { comp = app.project.item(i); break; }
var item = rq.items.add(comp);
var t = item.outputModule(1).templates.join(" | ");
var f = new File("/tmp/ae-templates.txt"); f.open("w"); f.write(t); f.close();
"ok";
