load("@io_bazel_rules_sass//:defs.bzl", "sass_binary")
load("//tensorboard/defs:defs.bzl", "tf_js_binary", "tf_ng_module", "tf_ts_library")
load("//tensorboard/defs:js.bzl", "tf_resource_digest_suffixer")

package(default_visibility = ["//tensorboard:internal"])

licenses(["notice"])

sass_binary(
    name = "line_chart_styles",
    src = "line_chart_component.scss",
    include_paths = ["external/npm/node_modules"],
    deps = ["//tensorboard/webapp/theme"],
)

tf_ng_module(
    name = "line_chart_v2",
    srcs = [
        "line_chart_component.ts",
        "line_chart_module.ts",
        "types.ts",
    ],
    assets = [
        "line_chart_component.ng.html",
        ":line_chart_styles",
    ],
    deps = [
        ":chart_sync_service",
        ":internal_utils",
        "//tensorboard/webapp/angular:expect_angular_cdk_overlay",
        "//tensorboard/webapp/widgets:resize_detector",
        "//tensorboard/webapp/widgets/line_chart_v2/lib:chart",
        "//tensorboard/webapp/widgets/line_chart_v2/lib:chart_types",
        "//tensorboard/webapp/widgets/line_chart_v2/lib:public_types",
        "//tensorboard/webapp/widgets/line_chart_v2/lib:scale",
        "//tensorboard/webapp/widgets/line_chart_v2/lib:utils",
        "//tensorboard/webapp/widgets/line_chart_v2/lib:uplot_chart",
        "//tensorboard/webapp/widgets/line_chart_v2/lib/worker:worker_chart",
        "//tensorboard/webapp/widgets/line_chart_v2/sub_view",
        "@npm//@angular/common",
        "@npm//@angular/core",
        "@npm//rxjs",
        "@npm//uplot",
    ],
)

tf_ts_library(
    name = "chart_sync_service",
    srcs = [
        "chart_sync_service.ts",
    ],
    deps = [
        "@npm//@angular/core",
        "@npm//rxjs",
    ],
)

tf_ts_library(
    name = "internal_utils",
    srcs = [
        "line_chart_internal_utils.ts",
    ],
    visibility = [
        "//tensorboard/webapp/widgets/line_chart_v2:__pkg__",
        "//tensorboard/webapp/widgets/line_chart_v2/sub_view:__pkg__",
    ],
    deps = [
        "//tensorboard/webapp/third_party:d3",
        "//tensorboard/webapp/widgets/line_chart_v2/lib:public_types",
        "//tensorboard/webapp/widgets/line_chart_v2/lib:utils",
    ],
)

tf_ts_library(
    name = "line_chart_utils",
    srcs = [
        "data_transformer.ts",
        "smoothing_worker_client.ts",
        "smoothing_resource.ts",
    ],
    deps = [
        ":smoothing_kernel",
        "//tensorboard/webapp/widgets/line_chart_v2/lib:public_types",
        "//tensorboard/webapp/widgets/line_chart_v2/lib:worker",
    ],
)

tf_ts_library(
    name = "smoothing_kernel",
    srcs = ["smoothing_kernel.ts"],
)

tf_ts_library(
    name = "smoothing_worker_lib",
    srcs = ["smoothing_worker_bridge.ts"],
    deps = [":smoothing_kernel"],
)

tf_js_binary(
    name = "smoothing_worker",
    compile = True,
    entry_point = "smoothing_worker_bridge.ts",
    deps = [":smoothing_worker_lib"],
)

tf_resource_digest_suffixer(
    name = "smoothing_resource",
    out = "smoothing_resource.ts",
    resources = {"%SMOOTHING_WORKER.js%": ":smoothing_worker.js"},
    template = "smoothing_resource.template.ts",
)

tf_ts_library(
    name = "line_chart_v2_tests",
    testonly = True,
    srcs = [
        "chart_sync_service_test.ts",
        "data_transformer_test.ts",
        "line_chart_component_test.ts",
        "line_chart_internal_utils_test.ts",
    ],
    deps = [
        ":chart_sync_service",
        ":smoothing_kernel",
        ":internal_utils",
        ":line_chart_utils",
        ":line_chart_v2",
        "//tensorboard/webapp/angular:expect_angular_cdk_overlay",
        "//tensorboard/webapp/angular:expect_angular_core_testing",
        "//tensorboard/webapp/widgets:resize_detector",
        "//tensorboard/webapp/widgets/line_chart_v2/lib:chart",
        "//tensorboard/webapp/widgets/line_chart_v2/lib:public_types",
        "//tensorboard/webapp/widgets/line_chart_v2/lib:scale",
        "//tensorboard/webapp/widgets/line_chart_v2/lib:testing",
        "//tensorboard/webapp/widgets/line_chart_v2/lib:utils",
        "@npm//@angular/common",
        "@npm//@angular/core",
        "@npm//@angular/platform-browser",
        "@npm//@types/jasmine",
    ],
)
