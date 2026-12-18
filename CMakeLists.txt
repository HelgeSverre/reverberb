cmake_minimum_required(VERSION 3.20)
project(Reverberb VERSION 0.1.0 LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
option(REVERBERB_BUILD_PLUGIN "Build the DPF VST3 and CLAP plug-ins" ON)
option(REVERBERB_STANDALONE "Build the live-input standalone and the test-signal preview" OFF)
set(REVERBERB_DPF_DIR "" CACHE PATH "Existing DPF checkout, including the Pugl submodule")
set(REVERBERB_OUTPUT_DIR "${CMAKE_CURRENT_SOURCE_DIR}/output" CACHE PATH "Finished plug-in bundles")

# The original fractional taps round each multiply before the addition.
# Fusing these changes the feedback trajectory, especially under modulation.
add_library(plate INTERFACE)
target_include_directories(plate INTERFACE plugin)
if(CMAKE_CXX_COMPILER_ID MATCHES "Clang|GNU")
    target_compile_options(plate INTERFACE -ffp-contract=off)
endif()

include(CTest)
if(BUILD_TESTING)
    add_executable(reverberb-tests tests/Test.cpp)
    target_link_libraries(reverberb-tests PRIVATE plate)
    add_test(NAME reverberb COMMAND reverberb-tests)
endif()

if(NOT REVERBERB_BUILD_PLUGIN)
    return()
endif()

if(REVERBERB_DPF_DIR)
    add_subdirectory("${REVERBERB_DPF_DIR}" "${CMAKE_BINARY_DIR}/_deps/dpf-build")
else()
    include(FetchContent)
    FetchContent_Declare(dpf
        GIT_REPOSITORY https://github.com/DISTRHO/DPF.git
        GIT_TAG 4238e1c7f0351bbe488d79f0899c540543ac7583
        UPDATE_DISCONNECTED TRUE)
    FetchContent_MakeAvailable(dpf)

    # The pinned wrapper accepts arbitrary non-empty CLAP state and asserts
    # on single-frame blocks. Only patch our private checkout.
    if(NOT FETCHCONTENT_SOURCE_DIR_DPF)
        find_package(Git REQUIRED)
        set(patch "${CMAKE_CURRENT_SOURCE_DIR}/cmake/dpf.patch")
        set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${patch}")
        execute_process(COMMAND "${GIT_EXECUTABLE}" apply --reverse --check "${patch}"
            WORKING_DIRECTORY "${dpf_SOURCE_DIR}" RESULT_VARIABLE needs_patch ERROR_QUIET)
        if(needs_patch)
            execute_process(COMMAND "${GIT_EXECUTABLE}" apply "${patch}"
                WORKING_DIRECTORY "${dpf_SOURCE_DIR}" COMMAND_ERROR_IS_FATAL ANY)
        endif()
    endif()
endif()

# As in Monolizer, create the native DGL target without the browser backends.
dpf__add_dgl_opengl(TRUE FALSE FALSE)
if(APPLE)
    # Don't register the same Objective-C classes as other DPF plug-ins in the host.
    target_compile_definitions(dgl-opengl PRIVATE DISTRHO_MACOS_NAMESPACE_TIME=Reverberb)
endif()

find_program(UV_EXECUTABLE uv REQUIRED)
set(resources "${CMAKE_CURRENT_BINARY_DIR}/generated")
file(GLOB artwork CONFIGURE_DEPENDS assets/ui/*.png assets/ui/*.ttf)
add_custom_command(
    OUTPUT "${resources}/Art.cpp" "${resources}/Art.hpp"
    COMMAND "${CMAKE_COMMAND}" -E make_directory "${resources}/input"
    COMMAND "${CMAKE_COMMAND}" -E copy_if_different ${artwork} "${resources}/input"
    COMMAND "${UV_EXECUTABLE}" run --no-project "${DPF_ROOT_DIR}/utils/res2c.py"
            Art "${resources}/input" "${resources}"
    DEPENDS ${artwork} "${DPF_ROOT_DIR}/utils/res2c.py"
    VERBATIM)

add_library(reverberb-art STATIC "${resources}/Art.cpp")
set_target_properties(reverberb-art PROPERTIES POSITION_INDEPENDENT_CODE ON CXX_VISIBILITY_PRESET hidden)
target_include_directories(reverberb-art PUBLIC "${resources}")

function(reverberb_plugin name)
    dpf_add_plugin(${name}
        TARGETS ${ARGN}
        FORCE_NATIVE_AUDIO_FALLBACK
        UI_TYPE opengl
        FILES_DSP plugin/ReverberbPlugin.cpp
        FILES_UI plugin/ReverberbUI.cpp)
    target_link_libraries(${name}-dsp PRIVATE plate)
    target_link_libraries(${name}-ui PRIVATE reverberb-art)
    target_include_directories(${name} PUBLIC plugin)
endfunction()

set(formats vst3 clap)
if(REVERBERB_STANDALONE)
    list(APPEND formats jack)
endif()
reverberb_plugin(Reverberb ${formats})
if(REVERBERB_STANDALONE)
    # Only this executable has an internal audio source and zero input channels.
    reverberb_plugin(ReverberbPreview jack)
    target_compile_definitions(ReverberbPreview PUBLIC REVERBERB_PREVIEW=1)
endif()

foreach(format vst3 clap)
    set(bundle "${CMAKE_CURRENT_BINARY_DIR}/bin/Reverberb.${format}")
    if(APPLE)
        add_custom_command(TARGET Reverberb-${format} POST_BUILD
            COMMAND codesign --force --sign - --timestamp=none "${bundle}" VERBATIM)
    endif()
    if(APPLE OR format STREQUAL "vst3")
        add_custom_command(TARGET Reverberb-${format} POST_BUILD
            COMMAND "${CMAKE_COMMAND}" -E copy_directory "${bundle}"
                    "${REVERBERB_OUTPUT_DIR}/Reverberb.${format}" VERBATIM)
    else()
        add_custom_command(TARGET Reverberb-${format} POST_BUILD
            COMMAND "${CMAKE_COMMAND}" -E make_directory "${REVERBERB_OUTPUT_DIR}"
            COMMAND "${CMAKE_COMMAND}" -E copy_if_different
                    "$<TARGET_FILE:Reverberb-${format}>" "${REVERBERB_OUTPUT_DIR}" VERBATIM)
    endif()
endforeach()
