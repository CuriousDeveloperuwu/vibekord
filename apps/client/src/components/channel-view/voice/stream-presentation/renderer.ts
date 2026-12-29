import { getOwnerWindow } from '@/helpers/owner-window';
import {
  getPassPlan,
  getRenderSize,
  type TCrop,
  type TPresentationPass,
  type TPresentationPreferences,
  type TSize
} from './model';
import { nisCoefficients } from './nis-coefficients';
import bilinear from './shaders/bilinear.glsl?raw';
import cas from './shaders/cas.glsl?raw';
import common from './shaders/common.glsl?raw';
import easu from './shaders/easu.glsl?raw';
import nis from './shaders/nis.glsl?raw';
import rcas from './shaders/rcas.glsl?raw';

const fragments = { bilinear, cas, easu, nis, rcas };
type TPass = TPresentationPass;
type TProgram = {
  program: WebGLProgram;
  source: WebGLUniformLocation | null;
  crop: WebGLUniformLocation | null;
  output: WebGLUniformLocation | null;
  flip: WebGLUniformLocation | null;
  sharpness: WebGLUniformLocation | null;
  coefficients: WebGLUniformLocation | null;
};

const vertex = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const requireResource = <T>(resource: T | null): T => {
  if (resource === null) throw new Error('WebGL resource unavailable');
  return resource;
};

const compile = (gl: WebGL2RenderingContext, type: number, source: string) => {
  const shader = requireResource(gl.createShader(type));
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(log ?? 'Shader compilation failed');
  }
  return shader;
};

const createProgram = (gl: WebGL2RenderingContext, pass: TPass): TProgram => {
  const vs = compile(gl, gl.VERTEX_SHADER, vertex);
  let fs: WebGLShader | undefined;
  let program: WebGLProgram | undefined;
  try {
    fs = compile(gl, gl.FRAGMENT_SHADER, common + '\n' + fragments[pass]);
    program = requireResource(gl.createProgram());
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) ?? 'Shader link failed');
    }
    return {
      program,
      source: gl.getUniformLocation(program, 'uSource'),
      crop: gl.getUniformLocation(program, 'uCrop'),
      output: gl.getUniformLocation(program, 'uOutput'),
      flip: gl.getUniformLocation(program, 'uFlip'),
      sharpness: gl.getUniformLocation(program, 'uSharpness'),
      coefficients: gl.getUniformLocation(program, 'uCoefficients')
    };
  } catch (error) {
    if (program) gl.deleteProgram(program);
    throw error;
  } finally {
    gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
  }
};

export const createPresentationRenderer = (canvas: HTMLCanvasElement) => {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    failIfMajorPerformanceCaveat: true
  });
  if (!gl) throw new Error('Hardware WebGL2 unavailable');

  const programs = new Map<TPass, TProgram>();
  const textures: WebGLTexture[] = [];
  let framebuffer: WebGLFramebuffer | undefined;
  let vao: WebGLVertexArrayObject | undefined;
  let videoTexture: WebGLTexture | undefined;
  let intermediate: WebGLTexture | undefined;
  let coefficientTexture: WebGLTexture | undefined;
  let sourceSize: TSize | undefined;
  let intermediateSize: TSize | undefined;
  let disposed = false;

  const maxTextureSize = Math.min(
    8192,
    gl.getParameter(gl.MAX_TEXTURE_SIZE) as number
  );
  const viewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
  const maxOutputSize = Math.min(
    4096,
    maxTextureSize,
    viewport[0],
    viewport[1],
    gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number
  );

  const makeTexture = (filter: number) => {
    const texture = requireResource(gl.createTexture());
    textures.push(texture);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  };

  const getProgram = (pass: TPass) => {
    let program = programs.get(pass);
    if (!program) {
      program = createProgram(gl, pass);
      programs.set(pass, program);
    }
    return program;
  };

  const prepareIntermediate = (size: TSize) => {
    gl.activeTexture(gl.TEXTURE0);
    if (!intermediate) intermediate = makeTexture(gl.LINEAR);
    if (!framebuffer) framebuffer = requireResource(gl.createFramebuffer());

    if (
      intermediateSize?.width !== size.width ||
      intermediateSize?.height !== size.height
    ) {
      gl.bindTexture(gl.TEXTURE_2D, intermediate);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        size.width,
        size.height,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        null
      );
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        intermediate,
        0
      );
      if (
        gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE
      ) {
        throw new Error('Stream framebuffer incomplete');
      }
      intermediateSize = size;
    }
    return { texture: intermediate, framebuffer };
  };

  const prepareCoefficients = () => {
    gl.activeTexture(gl.TEXTURE1);
    if (!coefficientTexture) {
      coefficientTexture = makeTexture(gl.NEAREST);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.R32F,
        6,
        128,
        0,
        gl.RED,
        gl.FLOAT,
        nisCoefficients
      );
    }
    gl.bindTexture(gl.TEXTURE_2D, coefficientTexture);
    gl.activeTexture(gl.TEXTURE0);
  };

  const draw = (
    pass: TPass,
    texture: WebGLTexture,
    crop: TCrop,
    target: TSize,
    targetFramebuffer: WebGLFramebuffer | null,
    sharpness: number
  ) => {
    const uniforms = getProgram(pass);
    gl.bindFramebuffer(gl.FRAMEBUFFER, targetFramebuffer);
    gl.viewport(0, 0, target.width, target.height);
    gl.useProgram(uniforms.program);
    if (pass === 'nis') prepareCoefficients();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(uniforms.source, 0);
    gl.uniform1i(uniforms.coefficients, 1);
    gl.uniform4i(uniforms.crop, crop.left, crop.top, crop.width, crop.height);
    gl.uniform2i(uniforms.output, target.width, target.height);
    gl.uniform1i(uniforms.flip, targetFramebuffer === null ? 1 : 0);
    gl.uniform1f(uniforms.sharpness, sharpness);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const { program } of programs.values()) gl.deleteProgram(program);
    for (const texture of textures) gl.deleteTexture(texture);
    if (framebuffer) gl.deleteFramebuffer(framebuffer);
    if (vao) gl.deleteVertexArray(vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(null);
    gl.bindVertexArray(null);
  };

  try {
    vao = requireResource(gl.createVertexArray());
    gl.bindVertexArray(vao);
    gl.activeTexture(gl.TEXTURE0);
    videoTexture = makeTexture(gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  } catch (error) {
    dispose();
    throw error;
  }

  const render = (
    video: HTMLVideoElement,
    crop: TCrop,
    display: TSize,
    prefs: TPresentationPreferences,
    zoom: number,
    fullscreen: boolean,
    newFrame: boolean
  ) => {
    if (disposed || gl.isContextLost()) {
      throw new Error('Stream renderer unavailable');
    }
    const source = { width: video.videoWidth, height: video.videoHeight };
    if (
      source.width > maxTextureSize ||
      source.height > maxTextureSize ||
      source.width * source.height > 8192 * 4320
    ) {
      throw new Error('Stream exceeds texture budget');
    }

    const target = getRenderSize(
      crop,
      display,
      getOwnerWindow(canvas).devicePixelRatio || 1,
      zoom,
      maxOutputSize,
      fullscreen ? 3840 * 2160 : 1920 * 1080
    );
    if (canvas.width !== target.width || canvas.height !== target.height) {
      canvas.width = target.width;
      canvas.height = target.height;
    }
    gl.activeTexture(gl.TEXTURE0);
    const input = requireResource(videoTexture ?? null);
    gl.bindTexture(gl.TEXTURE_2D, input);
    if (
      sourceSize?.width !== source.width ||
      sourceSize?.height !== source.height
    ) {
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        video
      );
      sourceSize = source;
    } else if (newFrame) {
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        video
      );
    }

    const sharpness = prefs.sharpness / 100;
    const [first, second] = getPassPlan(crop, target, prefs);
    if (!second) {
      draw(first, input, crop, target, null, sharpness);
    } else {
      const buffer = prepareIntermediate(target);
      draw(first, input, crop, target, buffer.framebuffer, 0);
      draw(
        second,
        buffer.texture,
        { ...target, left: 0, top: 0 },
        target,
        null,
        sharpness
      );
    }

    if (gl.getError() !== gl.NO_ERROR)
      throw new Error('Stream rendering failed');
  };

  return { render, dispose };
};
