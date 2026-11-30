package main

import (
	"context"
	"errors"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"strconv"
	"time"

	ui "github.com/temporalio/ui-server/v2/server"
	uiconfig "github.com/temporalio/ui-server/v2/server/config"
	uioptions "github.com/temporalio/ui-server/v2/server/server_options"
	"go.temporal.io/server/common/cluster"
	"go.temporal.io/server/common/config"
	"go.temporal.io/server/common/membership/static"
	"go.temporal.io/server/common/primitives"
	"go.temporal.io/server/schema/sqlite"
	"go.temporal.io/server/temporal"
)

func localConfiguration(directory, listen, namespace string) (*config.Config, []temporal.ServerOption, error) {
	host, rawPort, err := net.SplitHostPort(listen)
	if err != nil || (host != "localhost" && host != "127.0.0.1") {
		return nil, nil, errors.New("demo gRPC endpoint requires a loopback host and port")
	}
	port, err := strconv.Atoi(rawPort)
	if err != nil || port < 1 || port > 65535 {
		return nil, nil, errors.New("invalid demo gRPC port")
	}
	address := net.JoinHostPort("127.0.0.1", rawPort)
	db := &config.SQL{
		PluginName:        "sqlite",
		DatabaseName:      filepath.Join(directory, "temporal.db"),
		ConnectAttributes: map[string]string{"mode": "rwc"},
	}
	if _, err := os.Stat(db.DatabaseName); errors.Is(err, os.ErrNotExist) {
		if err := sqlite.SetupSchema(db); err != nil {
			return nil, nil, fmt.Errorf("initialize demo database: %w", err)
		}
	} else if err != nil {
		return nil, nil, err
	}
	ns, err := sqlite.NewNamespaceConfig("active", namespace, false, nil)
	if err != nil {
		return nil, nil, err
	}
	if err := sqlite.CreateNamespaces(db, ns); err != nil {
		return nil, nil, err
	}

	ca := filepath.Join(directory, "ca.crt")
	outbound := config.ClientTLS{ServerName: "localhost", RootCAFiles: []string{ca}}
	var cfg config.Config
	cfg.Global.Membership.MaxJoinDuration = 30 * time.Second
	cfg.Global.Membership.BroadcastAddress = "127.0.0.1"
	cfg.Global.TLS.Frontend.Server = config.ServerTLS{
		CertFile:          filepath.Join(directory, "server.crt"),
		KeyFile:           filepath.Join(directory, "server.key"),
		ClientCAFiles:     []string{ca},
		RequireClientAuth: true,
	}
	cfg.Global.TLS.SystemWorker = config.WorkerTLS{
		CertFile: filepath.Join(directory, "system.crt"),
		KeyFile:  filepath.Join(directory, "system.key"),
		Client:   outbound,
	}
	cfg.PublicClient.HostPort = address
	cfg.Persistence = config.Persistence{
		DefaultStore:     "demo",
		VisibilityStore:  "demo",
		NumHistoryShards: 1,
		DataStores:       map[string]config.DataStore{"demo": {SQL: db}},
	}
	cfg.ClusterMetadata = &cluster.Config{
		FailoverVersionIncrement: 10,
		MasterClusterName:        "active",
		CurrentClusterName:       "active",
		ClusterInformation: map[string]cluster.ClusterInformation{
			"active": {
				Enabled:                true,
				InitialFailoverVersion: 1,
				RPCAddress:             address,
				ClusterID:              "39e5a296-2b44-4e8b-8cf1-62f41425fc1d",
			},
		},
	}
	cfg.DCRedirectionPolicy.Policy = "noop"
	cfg.Archival.History.State = "disabled"
	cfg.Archival.Visibility.State = "disabled"
	cfg.NamespaceDefaults.Archival.History.State = "disabled"
	cfg.NamespaceDefaults.Archival.Visibility.State = "disabled"

	cfg.Services = make(map[string]config.Service)
	hosts := make(map[primitives.ServiceName]static.Hosts)
	var reservations []net.Listener
	defer func() {
		for _, socket := range reservations {
			socket.Close()
		}
	}()
	for _, name := range temporal.DefaultServices {
		servicePort := port
		if name != string(primitives.FrontendService) {
			socket, err := net.Listen("tcp", "127.0.0.1:0")
			if err != nil {
				return nil, nil, err
			}
			reservations = append(reservations, socket)
			servicePort = socket.Addr().(*net.TCPAddr).Port
		}
		cfg.Services[name] = config.Service{RPC: config.RPC{BindOnIP: "127.0.0.1", GRPCPort: servicePort}}
		hosts[primitives.ServiceName(name)] = static.SingleLocalHost(net.JoinHostPort("127.0.0.1", strconv.Itoa(servicePort)))
	}
	return &cfg, []temporal.ServerOption{temporal.WithStaticHosts(hosts)}, nil
}

func serveDemoUI(ctx context.Context, directory, address string, port int) error {
	config := &uiconfig.Config{
		Host:                "127.0.0.1",
		Port:                port,
		TemporalGRPCAddress: address,
		EnableUI:            true,
		HideLogs:            true,
		DisableNewsFetch:    true,
		TLS: uiconfig.TLS{
			CaFile:                 filepath.Join(directory, "ca.crt"),
			CertFile:               filepath.Join(directory, "reader.crt"),
			KeyFile:                filepath.Join(directory, "reader.key"),
			ServerName:             "localhost",
			EnableHostVerification: true,
		},
	}
	server := ui.NewServer(uioptions.WithConfigProvider(config))
	exited := make(chan error, 1)
	go func() { exited <- server.Start() }()
	select {
	case err := <-exited:
		return err
	case <-ctx.Done():
		server.Stop()
		return <-exited
	}
}
