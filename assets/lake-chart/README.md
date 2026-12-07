# Lake chart

One old-style chart of Lake Minnetonka. Bay water and town names link to pages that already exist. A tap draws a thin dashed ink-red line along that bay's own shore and sets its name in ink red; there is no pale fill on the water. The current page is marked with a cream tag reading “You are here,” in bold rust, marking that bay or town: centered on the tinted water where it fits, otherwise on the nearest open spot with a short pointer that ends on the tint (never on other water or the land across from it). The tag stays large enough to read on a phone, flips to the open parchment, and sits clear of the other names. A sale pin is optional, and only for a page that has a sale. A page with a sale uses this one chart for the pin; it does not also carry a static sale map. A page with two sales sets `data-pin2-x`, `data-pin2-y`, `data-pin2-addr`, `data-pin2-town`, `data-pin2-sold`, `data-pin2-price` (up to `pin3`). Pin positions come from the house's coordinates through the chart projection: x = 120.4 + (lon + 93.6839047) × 3009.7, y = 156.6 + (44.9748173 − lat) × 4328. No credit line goes on the chart or in its labels.

The drawing waits until the chart is near the screen. With JavaScript off, the image inside the figure stays.

The plate is the parchment ground, the dark green frame with tick marks, the title cartouche, the compass, the scale of miles, and the small bay names that are not links. Those names are decoration. Only the bays and towns in the list below can be tapped.

## Drop it on a page

Paste this figure once, where the chart should sit. Change `data-here` to this page. Set `data-focus` to `bays` on a bay page and `towns` on a town page. Leave `data-focus` off on a guide. Bay pages open with the bay names strong and the town names quiet. Town pages open the other way. Zooming in brings the quiet names back up, and then the smaller bays.

```html
<figure class="lake-chart" data-here="wayzata" aria-label="Chart of Lake Minnetonka.">
```

`data-here` must be one of the ids below. Leave it off on a page that is not a bay or a town, such as the bays guide or the weekly page.

`data-lake` chooses the drawing. It defaults to `minnetonka`, which loads `/assets/lake-chart/lake-minnetonka-chart.svg`. Another lake later is a new SVG that uses the same classes (`bay`, `town`, `minor`, `other`) plus `data-here` and the optional pin on each page.

Zoomed out, the chart shows towns and the large bays. A pinch zooms toward the point between the fingers (or, on a trackpad, a pinch; Chrome and Safari also report that as a wheel event with the control key down). A normal two-finger or mouse-wheel scroll never zooms, at full view or while zoomed: it always moves the page. The + and − buttons zoom toward the center of the map window. Reset, or zooming all the way out, restores the whole lake. With the chart at full size, one finger scrolls the page. Once it is zoomed, one finger pans and two fingers pinch. The point under the fingers stays put, and the lake stays inside the frame. The hint fades after the first zoom. Zoomed in, a parchment medallion sits behind the compass so the N is never on lake water. An open sale card is placed where it covers no bay name, and never the pin, You are here, or the zoom buttons.

Names open with the zoom. The whole lake keeps the major names that fit. Zooming in brings in the smaller real bays, towns, and places already in the chart data; zooming out hides them again. A name that would be cut by the frame, sit under the zoom buttons, cover a pin, cover You are here, or cover an open sale card stays hidden. Apostrophes follow the page names: Carson's, Robinson's, Browns, Grays, Libbs.

The scale of miles is a true scale of what is on screen. It is drawn on the plate, not inside the zooming map, and the bar and numbers change with the zoom (about 62 chart units to the mile). At full view it reads 0–1–2. Closer in it steps down to halves and quarters.

Each zoom control is a 44-pixel tap target. The parchment plate drawn inside it is 36 pixels, with an 8-pixel gap between plates and about 12 pixels of air from the frame.

## Optional sale pin

Add these on a page that has a sale. The numbers are positions on the chart, from 0 0 to 800 860. Leave them off everywhere else.

```html
<figure class="lake-chart" data-here="wayzata-bay"
  data-pin-x="652.8" data-pin-y="238"
  data-pin-addr="Woolsey Lane" data-pin-town="Woodland"
  data-pin-sold="Nov 2, 2026" data-pin-price="$6,227,200">
```

## Ids that link

Bays: `wayzata-bay`, `upper-lake`, `browns-bay`, `crystal-bay`, `carsons-bay`, `st-albans`, `smithtown-bay`, `st-louis-bay`, `robinsons-bay`, `carman-bay`, `north-arm`.

Lakes with their own page: `lake-virginia` (drawn from its own OpenStreetMap outline, relation 12855592, south of Smithtown Bay; it links to `/lake-virginia/` and carries `data-own-shore`, so its dashed trace follows its own outline instead of the Lake Minnetonka coast).

Towns: `wayzata`, `woodland`, `minnetonka-beach`, `orono`, `mound`, `spring-park`, `minnetrista`, `excelsior`, `greenwood`, `shorewood`, `deephaven`, `tonka-bay`, `victoria`.

Halsted Bay is drawn from its own outline (OpenStreetMap keeps it apart from the main lake) and named in dark italic on the water. It has no page, so it is not a link. The smaller bays, Libbs Lake, and Lake Minnewashta are drawn as names only. They have no page, so they are not links. Lake Minnewashta is its own lake, southwest of Excelsior. Do not invent a new id.

Under the chart, `On this map` is real HTML: a link where a page exists, plain text where it does not. The same block carries schema.org for Lake Minnetonka, Lake Minnewashta, and the bays, using OpenStreetMap coordinates only. Each bay or town page points its own place at `https://geoffreyserdar.com/#agent`.

Sale pin card: street name only, never the house number. On phone widths (430 px and under) the open card is a slim strip just under the chart frame, so it covers nothing on the map; on wider screens it sits on the map beside the pin, clear of bay names, the tag, the pin and the zoom buttons.
