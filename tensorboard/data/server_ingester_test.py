# Copyright 2020 The TensorFlow Authors. All Rights Reserved.
#
# Licensed under the Apache License, Version 2.0 (the "License");
# you may not use this file except in compliance with the License.
# You may obtain a copy of the License at
#
#     http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing, software
# distributed under the License is distributed on an "AS IS" BASIS,
# WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
# See the License for the specific language governing permissions and
# limitations under the License.
# ==============================================================================
"""Unit tests for `tensorboard.data.server_ingester`."""

import os
import subprocess
import tempfile
import threading
import time
from unittest import mock

import grpc

from tensorboard import test as tb_test
from tensorboard.data import grpc_provider
from tensorboard.data import ingester
from tensorboard.data import server_ingester
from tensorboard.util import grpc_util


class ExistingServerDataIngesterTest(tb_test.TestCase):
    def test(self):
        addr = "localhost:6806"
        with mock.patch.object(grpc, "secure_channel", autospec=True):
            ingester = server_ingester.ExistingServerDataIngester(
                addr,
                channel_creds_type=grpc_util.ChannelCredsType.LOCAL,
            )
            ingester.start()
        self.assertIsInstance(
            ingester.data_provider, grpc_provider.GrpcDataProvider
        )


class SubprocessServerDataIngesterTest(tb_test.TestCase):
    def test(self):
        # Create a fake server binary so that the `os.path.exists` check
        # passes.
        fake_binary_path = os.path.join(self.get_temp_dir(), "server")
        with open(fake_binary_path, "wb"):
            pass
        binary_info = server_ingester.ServerBinary(
            fake_binary_path, version=None
        )

        tmpdir = tempfile.TemporaryDirectory()
        self.enter_context(
            mock.patch.object(
                tempfile, "TemporaryDirectory", return_value=tmpdir
            )
        )
        port_file = os.path.join(tmpdir.name, "port")
        error_file = os.path.join(tmpdir.name, "startup_error")

        real_popen = subprocess.Popen

        # Stub out `subprocess.Popen` to write the port file.
        def fake_popen(subprocess_args, *args, **kwargs):
            def target():
                time.sleep(0.2)  # wait one cycle
                with open(port_file, "w") as outfile:
                    outfile.write("23456\n")

            result = mock.create_autospec(real_popen, instance=True)
            result.stdin = mock.Mock()
            result.poll = lambda: None
            result.pid = 789
            threading.Thread(target=target).start()
            return result

        tilde_logdir = "~/tmp/logs"
        expanded_logdir = os.path.expanduser(tilde_logdir)
        self.assertNotEqual(tilde_logdir, expanded_logdir)

        with mock.patch.object(subprocess, "Popen", wraps=fake_popen) as popen:
            with mock.patch.object(grpc, "secure_channel", autospec=True) as sc:
                ingester = server_ingester.SubprocessServerDataIngester(
                    server_binary=binary_info,
                    logdir=tilde_logdir,
                    reload_interval=5,
                    channel_creds_type=grpc_util.ChannelCredsType.LOCAL,
                    samples_per_plugin={
                        "scalars": 500,
                        "images": 0,
                    },
                    extra_flags=["--extra-flags", "--for-fun"],
                )
                ingester.start()
        self.assertIsInstance(
            ingester.data_provider, grpc_provider.GrpcDataProvider
        )

        expected_args = [
            fake_binary_path,
            "--logdir=%s" % expanded_logdir,
            "--reload=5",
            "--samples-per-plugin=scalars=500,images=all",
            "--port=0",
            "--port-file=%s" % port_file,
            "--die-after-stdin",
            "--error-file=%s" % error_file,
            "--verbose",  # logging is enabled in tests
            "--extra-flags",
            "--for-fun",
        ]
        popen.assert_called_once_with(expected_args, stdin=subprocess.PIPE)
        sc.assert_called_once_with(
            "localhost:23456", mock.ANY, options=mock.ANY
        )
        self.assertEqual(ingester._reload_request_path, port_file + ".reload")
        self.assertEqual(
            ingester._reload_done_path, port_file + ".reload.done"
        )

    def test_request_reload_waits_for_acknowledgment(self):
        ingester = server_ingester.SubprocessServerDataIngester(
            server_binary=server_ingester.ServerBinary(__file__, version=None),
            logdir=self.get_temp_dir(),
            reload_interval=5,
            channel_creds_type=grpc_util.ChannelCredsType.LOCAL,
        )
        ingester._reload_request_path = os.path.join(
            self.get_temp_dir(), "port.reload"
        )
        ingester._reload_done_path = os.path.join(
            self.get_temp_dir(), "port.reload.done"
        )
        ingester._process = mock.Mock()
        ingester._process.poll.return_value = None
        ingester._stdin_handle = mock.Mock()
        with open(ingester._reload_done_path, "w") as outfile:
            outfile.write("1\n")

        self.assertTrue(ingester.request_reload(timeout=1))
        with open(ingester._reload_request_path) as infile:
            self.assertEqual(infile.read(), "1\n")
        # The server sleeps until poked over stdin instead of polling.
        ingester._stdin_handle.write.assert_called_once_with(b"\n")
        ingester._stdin_handle.flush.assert_called_once_with()

    def test_request_reload_coalesces_concurrent_callers(self):
        data_ingester = server_ingester.SubprocessServerDataIngester(
            server_binary=server_ingester.ServerBinary(__file__, version=None),
            logdir=self.get_temp_dir(),
            reload_interval=5,
            channel_creds_type=grpc_util.ChannelCredsType.LOCAL,
        )
        data_ingester._reload_request_path = os.path.join(
            self.get_temp_dir(), "port.reload"
        )
        data_ingester._reload_done_path = os.path.join(
            self.get_temp_dir(), "port.reload.done"
        )
        data_ingester._process = mock.Mock()
        data_ingester._process.poll.return_value = None
        poked = threading.Event()
        data_ingester._stdin_handle = mock.Mock()
        data_ingester._stdin_handle.flush.side_effect = poked.set

        results = []
        errors = []

        def worker():
            try:
                results.append(data_ingester.request_reload(timeout=5))
            except Exception as err:
                errors.append(err)

        t1 = threading.Thread(target=worker)
        t2 = threading.Thread(target=worker)
        t1.start()
        self.assertTrue(poked.wait(timeout=2))
        t2.start()
        # Give t2 a moment to join the in-flight reload before acknowledging.
        time.sleep(0.05)
        with open(data_ingester._reload_done_path, "w") as outfile:
            outfile.write("1\n")
        t1.join(timeout=5)
        t2.join(timeout=5)

        self.assertEqual(errors, [])
        self.assertEqual(results, [True, True])
        self.assertEqual(data_ingester._reload_generation, 1)
        data_ingester._stdin_handle.write.assert_called_once_with(b"\n")

    def test_request_reload_tolerates_closed_stdin(self):
        data_ingester = server_ingester.SubprocessServerDataIngester(
            server_binary=server_ingester.ServerBinary(__file__, version=None),
            logdir=self.get_temp_dir(),
            reload_interval=5,
            channel_creds_type=grpc_util.ChannelCredsType.LOCAL,
        )
        data_ingester._reload_request_path = os.path.join(
            self.get_temp_dir(), "port.reload"
        )
        data_ingester._reload_done_path = os.path.join(
            self.get_temp_dir(), "port.reload.done"
        )
        data_ingester._process = mock.Mock()
        data_ingester._process.poll.return_value = 1
        data_ingester._stdin_handle = mock.Mock()
        data_ingester._stdin_handle.write.side_effect = BrokenPipeError()
        with open(data_ingester._reload_done_path, "w") as outfile:
            outfile.write("0\n")

        with self.assertRaises(ingester.ReloadError):
            data_ingester.request_reload(timeout=60)

    def test_request_reload_stops_when_server_exits(self):
        data_ingester = server_ingester.SubprocessServerDataIngester(
            server_binary=server_ingester.ServerBinary(__file__, version=None),
            logdir=self.get_temp_dir(),
            reload_interval=5,
            channel_creds_type=grpc_util.ChannelCredsType.LOCAL,
        )
        data_ingester._reload_request_path = os.path.join(
            self.get_temp_dir(), "port.reload"
        )
        data_ingester._reload_done_path = os.path.join(
            self.get_temp_dir(), "port.reload.done"
        )
        data_ingester._process = mock.Mock()
        data_ingester._process.poll.return_value = 1
        with open(data_ingester._reload_done_path, "w") as outfile:
            outfile.write("0\n")

        with self.assertRaisesRegex(ingester.ReloadError, "exited"):
            data_ingester.request_reload(timeout=60)

    def test_request_reload_raises_after_supported_server_times_out(self):
        data_ingester = server_ingester.SubprocessServerDataIngester(
            server_binary=server_ingester.ServerBinary(__file__, version=None),
            logdir=self.get_temp_dir(),
            reload_interval=5,
            channel_creds_type=grpc_util.ChannelCredsType.LOCAL,
        )
        data_ingester._reload_request_path = os.path.join(
            self.get_temp_dir(), "port.reload"
        )
        data_ingester._reload_done_path = os.path.join(
            self.get_temp_dir(), "port.reload.done"
        )
        data_ingester._process = mock.Mock()
        data_ingester._process.poll.return_value = None
        with open(data_ingester._reload_done_path, "w") as outfile:
            outfile.write("0\n")

        with self.assertRaisesRegex(ingester.ReloadError, "within"):
            data_ingester.request_reload(timeout=0.01)


class ServerInfoTest(tb_test.TestCase):
    def test_version_none(self):
        b = server_ingester.ServerBinary("./server", version=None)
        self.assertTrue(b.at_least_version("0.1.0"))
        self.assertTrue(b.at_least_version("999.999.999"))

    def test_version_final_release(self):
        b = server_ingester.ServerBinary("./server", version="0.4.0")
        self.assertTrue(b.at_least_version("0.4.0"))
        self.assertFalse(b.at_least_version("0.5.0a0"))
        self.assertFalse(b.at_least_version("0.5.0"))

    def test_version_prerelease(self):
        b = server_ingester.ServerBinary("./server", version="0.5.0a0")
        self.assertTrue(b.at_least_version("0.4.0"))
        self.assertTrue(b.at_least_version("0.5.0a0"))
        self.assertFalse(b.at_least_version("0.5.0"))


if __name__ == "__main__":
    tb_test.main()
