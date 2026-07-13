// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {SealedProcurement} from "../SealedProcurement.sol";

/// @title Test helper: a buyer contract that rejects ETH transfers
/// @author fhe-sealed-procurement (graduation project)
/// @notice Used only in tests to prove the pull-pattern property: a recipient
///         that reverts on ETH transfer only blocks its own withdrawal and
///         cannot lock anyone else's funds (threat-model §2, refund DoS row).
///         It has no receive/fallback, so withdraw() to it must revert with
///         EthTransferFailed while its pendingReturns stay claimable.
contract RejectingBuyer {
    /// @notice The procurement notice this contract deployed as buyer.
    SealedProcurement public immutable notice;

    /// @notice Deploys a procurement notice with this contract as the buyer.
    /// @param arbiter 2-of-3 arbiter address.
    /// @param budget Budget ceiling in gwei; msg.value must be budget * 1 gwei.
    /// @param bidDeadline Bid deadline timestamp.
    /// @param deposit Bid deposit in wei.
    constructor(address arbiter, uint64 budget, uint256 bidDeadline, uint256 deposit) payable {
        notice = new SealedProcurement{value: msg.value}(
            arbiter,
            budget,
            0,
            bidDeadline,
            deposit,
            1000,
            3600,
            3600,
            3600
        );
    }

    /// @notice Attempt to pull this contract's refund; the ETH send back
    ///         here reverts, so the procurement must raise EthTransferFailed.
    function doWithdraw() external {
        notice.withdraw();
    }
}
