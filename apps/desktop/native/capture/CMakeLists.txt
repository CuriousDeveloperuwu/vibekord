cmake_minimum_required(VERSION 3.20)
project(vibekord_capture LANGUAGES CXX)

# Linux is the established runtime. Windows is an opt-in developer build.
if(NOT CMAKE_SYSTEM_NAME MATCHES "^(Linux|Windows)$")
  message(FATAL_ERROR "Unsupported capture helper platform")
endif()
set(VIBEKORD_OBS_SOURCE "" CACHE PATH "Source tree matching the Windows OBS release binaries")
set(VIBEKORD_OBS_IMPORT_LIB "" CACHE FILEPATH "Import library for the matching obs.dll")
if(WIN32 AND VIBEKORD_OBS_SOURCE)
  if(NOT EXISTS "${VIBEKORD_OBS_IMPORT_LIB}")
    message(FATAL_ERROR "The matching obs.dll import library is required")
  endif()
  set(OBS_RELEASE_CANDIDATE 0)
  set(OBS_BETA 0)
  configure_file("${VIBEKORD_OBS_SOURCE}/libobs/obsconfig.h.in" "${CMAKE_CURRENT_BINARY_DIR}/obsconfig.h" @ONLY)
  add_library(OBS::libobs UNKNOWN IMPORTED)
  set_target_properties(OBS::libobs PROPERTIES
    IMPORTED_LOCATION "${VIBEKORD_OBS_IMPORT_LIB}"
    INTERFACE_INCLUDE_DIRECTORIES "${VIBEKORD_OBS_SOURCE}/libobs;${CMAKE_CURRENT_BINARY_DIR}")
else()
  find_package(libobs CONFIG REQUIRED)
endif()
if(WIN32)
  if(NOT MSVC)
    message(FATAL_ERROR "Use the MSVC toolchain matching the Windows OBS SDK")
  endif()
  set(default_graphics "libobs-d3d11.dll")
else()
  find_package(PkgConfig REQUIRED)
  pkg_check_modules(WAYLAND REQUIRED IMPORTED_TARGET wayland-client)
  pkg_check_modules(GLIB REQUIRED IMPORTED_TARGET glib-2.0)
  find_package(X11 REQUIRED)
  set(default_graphics "libobs-opengl.so")
endif()

set(VIBEKORD_OBS_MODULE_DIR "" CACHE PATH "Override OBS module library directory")
set(VIBEKORD_OBS_MODULE_DATA_DIR "" CACHE PATH "Override OBS module data directory")
set(VIBEKORD_OBS_GRAPHICS "${default_graphics}" CACHE STRING "OBS graphics library")
if((VIBEKORD_OBS_MODULE_DIR AND NOT VIBEKORD_OBS_MODULE_DATA_DIR) OR
   (VIBEKORD_OBS_MODULE_DATA_DIR AND NOT VIBEKORD_OBS_MODULE_DIR))
  message(FATAL_ERROR "Set both OBS module directories or neither")
endif()

add_executable(vibekord-capture src/main.cpp src/capture-smoke.cpp)
target_compile_features(vibekord-capture PRIVATE cxx_std_17)
target_link_libraries(vibekord-capture PRIVATE OBS::libobs)
if(WIN32)
  target_sources(vibekord-capture PRIVATE src/windows-monitor-picker.cpp src/windows-capture-source.cpp)
  target_link_libraries(vibekord-capture PRIVATE comctl32 ws2_32)
  target_compile_definitions(vibekord-capture PRIVATE NOMINMAX WIN32_LEAN_AND_MEAN _WIN32_WINNT=0x0A00)
  target_compile_options(vibekord-capture PRIVATE /W4 /utf-8)
  target_link_options(vibekord-capture PRIVATE "/MANIFESTDEPENDENCY:type='win32' name='Microsoft.Windows.Common-Controls' version='6.0.0.0' processorArchitecture='*' publicKeyToken='6595b64144ccf1df' language='*'")
else()
  target_link_libraries(vibekord-capture PRIVATE PkgConfig::WAYLAND PkgConfig::GLIB X11::X11)
  target_compile_options(vibekord-capture PRIVATE -Wall -Wextra -Wpedantic)
endif()
target_compile_definitions(vibekord-capture PRIVATE
  VIBEKORD_OBS_MODULE_DIR="${VIBEKORD_OBS_MODULE_DIR}"
  VIBEKORD_OBS_MODULE_DATA_DIR="${VIBEKORD_OBS_MODULE_DATA_DIR}"
  VIBEKORD_OBS_GRAPHICS="${VIBEKORD_OBS_GRAPHICS}"
)

if(NOT WIN32)
# libobs resolves obs-nvenc-test relative to the running executable, not PATH.
# Use the matching system OBS runtime for Linux development. Packaging will
# ship the matching executable instead of a link to the host installation.
find_program(VIBEKORD_OBS_NVENC_TEST NAMES obs-nvenc-test
  PATHS /usr/bin /usr/local/bin NO_DEFAULT_PATH)
if(VIBEKORD_OBS_NVENC_TEST)
  add_custom_target(vibekord-nvenc-runtime
    COMMAND ${CMAKE_COMMAND} -E create_symlink
      "${VIBEKORD_OBS_NVENC_TEST}"
      "$<TARGET_FILE_DIR:vibekord-capture>/obs-nvenc-test"
    VERBATIM
  )
  # TARGET_FILE_DIR does not create an implicit target dependency with CMP0112 NEW.
  add_dependencies(vibekord-capture vibekord-nvenc-runtime)
else()
  message(STATUS "obs-nvenc-test not found; NVIDIA encoder probing may be unavailable")
endif()

endif()

include(CTest)
if(BUILD_TESTING)
  if(WIN32)
    add_executable(managed-input-test tests/windows-managed-input-test.cpp)
  else()
    add_executable(managed-input-test tests/managed-input-test.cpp)
  endif()
  target_include_directories(managed-input-test PRIVATE src)
  target_compile_features(managed-input-test PRIVATE cxx_std_17)
  add_test(NAME capture-managed-input COMMAND managed-input-test)
  add_executable(hardware-encoders-test tests/hardware-encoders-test.cpp)
  target_include_directories(hardware-encoders-test PRIVATE src)
  target_compile_features(hardware-encoders-test PRIVATE cxx_std_17)
  add_test(NAME capture-hardware-encoders COMMAND hardware-encoders-test)
  add_executable(capture-profile-test tests/capture-profile-test.cpp)
  target_include_directories(capture-profile-test PRIVATE src)
  target_compile_features(capture-profile-test PRIVATE cxx_std_17)
  add_test(NAME capture-custom-profile COMMAND capture-profile-test)
  add_executable(league-follow-policy-test tests/league-follow-policy-test.cpp)
  target_include_directories(league-follow-policy-test PRIVATE src)
  target_compile_features(league-follow-policy-test PRIVATE cxx_std_17)
  # Assert-based tests must remain active in Release builds as well.
  if(MSVC)
    target_compile_options(league-follow-policy-test PRIVATE /UNDEBUG)
  else()
    target_compile_options(league-follow-policy-test PRIVATE -UNDEBUG)
  endif()
  add_test(NAME capture-league-follow-policy COMMAND league-follow-policy-test)
  add_executable(progress-watchdog-test tests/progress-watchdog-test.cpp)
  target_include_directories(progress-watchdog-test PRIVATE src)
  target_compile_features(progress-watchdog-test PRIVATE cxx_std_17)
  add_test(NAME capture-progress-watchdog COMMAND progress-watchdog-test)
  add_executable(luma-range-sample-test tests/luma-range-sample-test.cpp)
  target_include_directories(luma-range-sample-test PRIVATE src)
  target_compile_features(luma-range-sample-test PRIVATE cxx_std_17)
  add_test(NAME capture-luma-range COMMAND luma-range-sample-test)
  add_executable(preview-packets-test tests/preview-packets-test.cpp)
  target_include_directories(preview-packets-test PRIVATE src)
  target_compile_features(preview-packets-test PRIVATE cxx_std_17)
  add_test(NAME capture-preview-packets COMMAND preview-packets-test)
  add_test(NAME capture-help COMMAND vibekord-capture --help)
  add_test(NAME capture-invalid-command COMMAND vibekord-capture --invalid)
  set_tests_properties(capture-invalid-command PROPERTIES WILL_FAIL TRUE)
  # The GPU/display probe requires a real desktop session; run it explicitly.
endif()
