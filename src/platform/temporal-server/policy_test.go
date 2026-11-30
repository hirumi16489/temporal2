package main

import (
	"context"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"fmt"
	"strings"
	"testing"

	commonpb "go.temporal.io/api/common/v1"
	taskqueuepb "go.temporal.io/api/taskqueue/v1"
	"go.temporal.io/api/workflowservice/v1"
	"go.temporal.io/server/common/authorization"
	"google.golang.org/grpc/credentials"
)

func testPolicy() policyFile {
	return policyFile{
		Namespace:          "default",
		WorkflowTaskQueues: map[string]string{"Personal": "personal-queue", "Room": "room-queue"},
		Clients: []clientPolicy{
			{ID: "client-a", CertificateFingerprints: []string{testPin("client-a")}, WorkflowTypes: []string{"Personal"}, WorkflowIDPrefix: "a-"},
			{ID: "client-b", CertificateFingerprints: []string{testPin("client-b")}, WorkflowTypes: []string{"Room"}, WorkflowIDPrefix: "b-"},
		},
		WorkerCertificates: []string{testPin("worker")},
	}
}

func testPin(id string) string {
	return fmt.Sprintf("%X", sha256.Sum256([]byte(id)))
}

func testAuthInfo(id string, verified bool) *authorization.AuthInfo {
	leaf := &x509.Certificate{Raw: []byte(id)}
	state := tls.ConnectionState{PeerCertificates: []*x509.Certificate{leaf}}
	if verified {
		state.VerifiedChains = [][]*x509.Certificate{{leaf}}
	}
	return &authorization.AuthInfo{TLSConnection: &credentials.TLSInfo{State: state}, AuthToken: "client-a"}
}

func TestCertificatePolicyScopesAuthority(t *testing.T) {
	policy, err := compilePolicy(testPolicy(), nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name, id, method, namespace, kind, queue, workflowID string
		verified, allowed                                    bool
	}{
		{"personal", "client-a", "StartWorkflowExecution", "default", "Personal", "personal-queue", "a-1", true, true},
		{"room", "client-b", "StartWorkflowExecution", "default", "Room", "room-queue", "b-1", true, true},
		{"wrong type", "client-a", "StartWorkflowExecution", "default", "Room", "room-queue", "a-1", true, false},
		{"wrong queue", "client-a", "StartWorkflowExecution", "default", "Personal", "room-queue", "a-1", true, false},
		{"wrong namespace", "client-a", "StartWorkflowExecution", "other", "Personal", "personal-queue", "a-1", true, false},
		{"wrong ID", "client-a", "StartWorkflowExecution", "default", "Personal", "personal-queue", "b-1", true, false},
		{"unknown cert", "unknown", "StartWorkflowExecution", "default", "Personal", "personal-queue", "a-1", true, false},
		{"unverified cert", "client-a", "StartWorkflowExecution", "default", "Personal", "personal-queue", "a-1", false, false},
		{"worker cannot start", "worker", "StartWorkflowExecution", "default", "Personal", "personal-queue", "a-1", true, false},
		{"alternate start", "client-a", "SignalWithStartWorkflowExecution", "default", "Personal", "personal-queue", "a-1", true, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			claims, err := policy.GetClaims(testAuthInfo(tc.id, tc.verified))
			if err != nil {
				t.Fatal(err)
			}
			result, err := policy.Authorize(context.Background(), claims, &authorization.CallTarget{
				APIName: workflowService + tc.method, Namespace: tc.namespace,
				Request: &workflowservice.StartWorkflowExecutionRequest{
					Namespace: tc.namespace, WorkflowId: tc.workflowID,
					WorkflowType: &commonpb.WorkflowType{Name: tc.kind},
					TaskQueue:    &taskqueuepb.TaskQueue{Name: tc.queue},
				},
			})
			if err != nil || (result.Decision == authorization.DecisionAllow) != tc.allowed {
				t.Fatalf("got %+v, %v; allowed should be %v", result, err, tc.allowed)
			}
		})
	}
}

func TestPolicyRejectsOverlappingOwnership(t *testing.T) {
	file := testPolicy()
	file.Clients[1].WorkflowIDPrefix = "a-extra-"
	if _, err := compilePolicy(file, nil); err == nil || !strings.Contains(err.Error(), "disjoint") {
		t.Fatalf("expected ownership error, got %v", err)
	}
	file = testPolicy()
	file.WorkerCertificates = file.Clients[0].CertificateFingerprints
	if _, err := compilePolicy(file, nil); err == nil || !strings.Contains(err.Error(), "exactly one") {
		t.Fatalf("expected duplicated certificate error, got %v", err)
	}
}
