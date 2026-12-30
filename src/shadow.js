// Shadows: nothing in the city moves, so its two shadow maps, a sharp one around the camera and a wide soft one as
// far as shadows can be seen, are drawn again only when the sun moves or the camera has gone some way
'use strict';

// range is how wide each map is, step how far the camera goes before it is drawn again, both in meters,
// smallest the size of the smallest building in it and trees how far out it has trees
const shadowMaps = [{range: 1800, step: 150, smallest: 0, trees: 1500}, {range: 18000, step: 2200, smallest: 4, trees: 5000}];
let shadowSun, shadowTexture, shadowDrawing; // shadowDrawing is the map being drawn, for what draws differently in it

// takes the place of the engine's own, which draws one map every frame; both maps are side by side in one texture
render3DRenderShadowMap = ()=>
{
    const gl = glContext, r = render3D, size = min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE)/2);
    let redraw = !shadowSun || r.sunDirection.distance(shadowSun) > 1e-6;
    if (!shadowTexture || r.shadowTexture != shadowTexture)
        makeShadowTexture(size), redraw = true;
    shadowSun = r.sunDirection.copy();

    for (const [i, map] of shadowMaps.entries())
    {
        const forward = r.cameraForward, center = r.camera.pos.add(vec3(forward.x, 0, forward.z).scale(map.range*.25));
        center.y = 0;
        if (!redraw && map.center && center.distance(map.center) < map.step) continue;
        map.center = center;
        shadowDrawing = map;
        r.shadowRange = map.range;
        r.shadowCenter = center;
        r.updateShadowMatrix();
        setShaderUniform(i ? 'uShadowFar' : 'uShadowNear', r.shadowMatrix.copy());
        setShaderUniform('uPull', 0);

        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, null); // the map can not be read while it is drawn
        gl.activeTexture(gl.TEXTURE0);
        gl.bindFramebuffer(gl.FRAMEBUFFER, r.shadowFramebuffer);
        gl.viewport(i*size, 0, size, size);
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(i*size, 0, size, size);
        gl.depthMask(true);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST);
        gl.disable(gl.BLEND);
        gl.disable(gl.CULL_FACE);
        // pushes back what the light only grazes, so ground and roofs do not shade themselves in stripes,
        // and leaves the walls that throw the shadows where they are
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(2.5, 4);
        r.shadowPassMatrix = r.shadowMatrix;
        render3DUseShadowProgram(r.shadowShader);
        r.shadowPass = true;
        try
        {
            render3DDrawObjects(engineObjects.filter(o=> o instanceof EngineObject3D && o.castShadow));
            r.flush();
            render3DFlushInstances();
        }
        finally
        {
            r.shadowPass = false;
            shadowDrawing = undefined;
            setShaderUniform('uPull', 1);
            gl.disable(gl.POLYGON_OFFSET_FILL);
            gl.disable(gl.SCISSOR_TEST);
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.viewport(0, 0, glCanvas.width, glCanvas.height);
        }
        if (!redraw) break; // one a frame is enough on the move
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, r.shadowTexture);
    gl.activeTexture(gl.TEXTURE0);
};

function makeShadowTexture(size)
{
    // the engine makes its own kind, only its size is not what is needed here
    const gl = glContext, r = render3D;
    render3DUpdateShadowMap(size);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, shadowTexture = r.shadowTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, size*2, size, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    gl.activeTexture(gl.TEXTURE0);
}
