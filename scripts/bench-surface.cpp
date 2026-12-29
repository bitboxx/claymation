// Draw just the material on an offscreen surface. Alternate the order of each pair
// to spread warmup and clock changes across both paths. Times include glFinish.
#include <EGL/egl.h>
#include <GLES3/gl3.h>
#include <algorithm>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <vector>
#include "shader.inc"

constexpr int width = 1280, height = 720;
using Clock = std::chrono::steady_clock;

GLuint shader(GLenum type, const char* src) {
  GLuint id = glCreateShader(type);
  glShaderSource(id, 1, &src, nullptr);
  glCompileShader(id);
  GLint ok;
  glGetShaderiv(id, GL_COMPILE_STATUS, &ok);
  if (!ok) {
    char log[4096];
    glGetShaderInfoLog(id, sizeof log, nullptr, log);
    std::fprintf(stderr, "%s\n", log);
    std::exit(2);
  }
  return id;
}

GLuint program(const char* fragment) {
  GLuint p = glCreateProgram();
  glAttachShader(p, shader(GL_VERTEX_SHADER, R"(#version 300 es
out highp vec3 vClayPos;
uniform float shift;
void main() {
  vec2 uv = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(uv * 2. - 1., 0., 1.);
  vClayPos = vec3((uv - .5) * vec2(4., 2.25) + vec2(shift, 0.), -.73);
})"));
  glAttachShader(p, shader(GL_FRAGMENT_SHADER, fragment));
  glLinkProgram(p);
  GLint linked;
  glGetProgramiv(p, GL_LINK_STATUS, &linked);
  if (!linked) {
    char log[4096];
    glGetProgramInfoLog(p, sizeof log, nullptr, log);
    std::fprintf(stderr, "%s\n", log);
    std::exit(3);
  }
  glUseProgram(p);
  auto set = [=](const char* n, float v) { glUniform1f(glGetUniformLocation(p, n), v); };
  set("uClayScale", 4); set("uClayTint", .5f); set("uClayDetail", .007f);
  set("uClayPrints", .6f); set("uClayGrip", .3f); set("uClayOff", 0);
  return p;
}

int main() {
  auto display = eglGetDisplay(EGL_DEFAULT_DISPLAY);
  if (!eglInitialize(display, nullptr, nullptr)) return 1;
  EGLint attr[] = { EGL_RED_SIZE, 8, EGL_GREEN_SIZE, 8, EGL_BLUE_SIZE, 8, EGL_ALPHA_SIZE, 8,
    EGL_SURFACE_TYPE, EGL_PBUFFER_BIT, EGL_RENDERABLE_TYPE, EGL_OPENGL_ES3_BIT, EGL_NONE };
  EGLConfig config;
  EGLint count;
  if (!eglChooseConfig(display, attr, &config, 1, &count) || !count) return 2;
  EGLint size[] = { EGL_WIDTH, width, EGL_HEIGHT, height, EGL_NONE };
  EGLint ver[] = { EGL_CONTEXT_CLIENT_VERSION, 3, EGL_NONE };
  auto surface = eglCreatePbufferSurface(display, config, size);
  auto context = eglCreateContext(display, config, EGL_NO_CONTEXT, ver);
  if (!eglMakeCurrent(display, surface, surface, context)) return 3;
  glViewport(0, 0, width, height);
  GLuint programs[] = { program(fragments[0]), program(fragments[1]) };
  std::vector<double> times[2];
  std::vector<unsigned char> frames[2];
  for (int i = -24; i < 80; i++) for (int j = 0; j < 2; j++) {
    int k = j ^ (i & 1);
    glUseProgram(programs[k]);
    glUniform1f(glGetUniformLocation(programs[k], "shift"), i * .001f);
    // The opaque triangle covers the entire surface. Drain setup work before timing.
    glFinish();
    auto start = Clock::now();
    glDrawArrays(GL_TRIANGLES, 0, 3);
    glFinish();
    auto ms = std::chrono::duration<double, std::milli>(Clock::now() - start).count();
    if (i >= 0) times[k].push_back(ms);
    if (i == 0) {
      frames[k].resize(width * height * 4);
      glReadPixels(0, 0, width, height, GL_RGBA, GL_UNSIGNED_BYTE, frames[k].data());
    }
    if (glGetError() != GL_NO_ERROR) return 4;
  }
  double sum = 0;
  int peak = 0;
  for (int i = 0; i < 4 * width * height; i++) {
    int d = std::abs(int(frames[0][i]) - int(frames[1][i]));
    sum += d;
    peak = std::max(peak, d);
  }
  std::printf(R"({"device":"%s","mae":%.6f,"peak":%d)", glGetString(GL_RENDERER), sum / (3 * width * height), peak);
  for (int k = 0; k < 2; k++) {
    std::printf(",\"%s\":[", k ? "fast" : "full");
    for (size_t i = 0; i < times[k].size(); i++) std::printf("%s%.6f", i ? "," : "", times[k][i]);
    std::printf("]");
  }
  std::puts("}");
  eglMakeCurrent(display, EGL_NO_SURFACE, EGL_NO_SURFACE, EGL_NO_CONTEXT);
  eglDestroyContext(display, context);
  eglDestroySurface(display, surface);
  eglTerminate(display);
}
